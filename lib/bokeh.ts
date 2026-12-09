
import type { ImageSegmenter } from "@mediapipe/tasks-vision";

export async function createSegmenter(
  mode: "IMAGE" | "VIDEO" = "VIDEO"
): Promise<ImageSegmenter> {
  // Load MediaPipe hanya di browser
  const { FilesetResolver, ImageSegmenter } =
    await import("@mediapipe/tasks-vision");

  const vision = await FilesetResolver.forVisionTasks(
    "/wasm"
  );

  const options = {
    runningMode: mode,
    outputCategoryMask: false,
    outputConfidenceMasks: true,
  };

  const modelAssetPath =
    "/models/selfie_segmenter.tflite";

  try {
    const segmenter =
      await ImageSegmenter.createFromOptions(vision, {
        ...options,
        baseOptions: {
          modelAssetPath,
          delegate: "GPU",
        },
      });

    console.log("MediaPipe GPU ready");
    return segmenter;
  } catch (error) {
    console.warn("GPU unavailable, using CPU", error);

    const segmenter =
      await ImageSegmenter.createFromOptions(vision, {
        ...options,
        baseOptions: {
          modelAssetPath,
          delegate: "CPU",
        },
      });

    console.log("MediaPipe CPU ready");
    return segmenter;
  }
}

export class BokehRenderer {
  private input = document.createElement("canvas");
  private mask = document.createElement("canvas");
  private foreground = document.createElement("canvas");
  private background = document.createElement("canvas");

  private maskImage: ImageData | null = null;
  private previousMask: Float32Array | null = null;
  private lastTimestamp = -1;

  reset() {
    this.previousMask = null;
  }

  render(
    source: HTMLVideoElement | HTMLImageElement,
    output: HTMLCanvasElement,
    segmenter: ImageSegmenter,
    blur: number,
    isPhoto = false
  ): boolean {
    const sourceWidth =
      source instanceof HTMLVideoElement
        ? source.videoWidth
        : source.naturalWidth;

    const sourceHeight =
      source instanceof HTMLVideoElement
        ? source.videoHeight
        : source.naturalHeight;

    if (!sourceWidth || !sourceHeight) {
      return false;
    }

    // Batasi resolusi agar webcam lebih ringan
    const maxSize = isPhoto ? 1280 : 720;

    const scale = Math.min(
      1,
      maxSize / Math.max(sourceWidth, sourceHeight)
    );

    const width = Math.max(
      1,
      Math.round(sourceWidth * scale)
    );

    const height = Math.max(
      1,
      Math.round(sourceHeight * scale)
    );

    if (
      output.width !== width ||
      output.height !== height
    ) {
      output.width = width;
      output.height = height;

      this.foreground.width = width;
      this.foreground.height = height;
    }

    // Input segmentasi beresolusi rendah
    const inputScale = Math.min(
      1,
      256 / Math.max(sourceWidth, sourceHeight)
    );

    const iw = Math.max(
      1,
      Math.round(sourceWidth * inputScale)
    );

    const ih = Math.max(
      1,
      Math.round(sourceHeight * inputScale)
    );

    if (
      this.input.width !== iw ||
      this.input.height !== ih
    ) {
      this.input.width = iw;
      this.input.height = ih;
    }

    const inputCtx = this.input.getContext("2d")!;
    const ctx = output.getContext("2d")!;

    inputCtx.drawImage(source, 0, 0, iw, ih);

    // Blur 0 berarti gambar asli
    if (blur <= 0) {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(source, 0, 0, width, height);
      this.previousMask = null;
      return true;
    }

    let rendered = false;

    type Mask = {
      width: number;
      height: number;
      getAsFloat32Array(): Float32Array;
    };

    const composite = (result: {
      confidenceMasks?: Mask[];
    }) => {
      const masks = result.confidenceMasks;

      if (!masks || masks.length === 0) {
        throw new Error("Segmentation mask not found.");
      }

      const personMask =
        masks.length >= 2 ? masks[1] : masks[0];

      const data = personMask.getAsFloat32Array();

      const mw = personMask.width;
      const mh = personMask.height;

      if (
        !this.maskImage ||
        this.mask.width !== mw ||
        this.mask.height !== mh
      ) {
        this.mask.width = mw;
        this.mask.height = mh;

        this.maskImage = new ImageData(mw, mh);
        this.previousMask = null;
      }

      const pixels = this.maskImage.data;

      // Temporal smoothing ringan
      if (
        !this.previousMask ||
        this.previousMask.length !== data.length ||
        isPhoto
      ) {
        this.previousMask = new Float32Array(data);
      }

      for (let i = 0; i < data.length; i++) {
        const probability = data[i];

        const smooth = isPhoto
          ? probability
          : 0.9 * probability +
            0.1 * this.previousMask[i];

        this.previousMask[i] = smooth;

        // Mempertegas batas foreground
        const alpha = Math.max(
          0,
          Math.min(1, (smooth - 0.15) / 0.7)
        );

        const j = i * 4;

        pixels[j] = 255;
        pixels[j + 1] = 255;
        pixels[j + 2] = 255;
        pixels[j + 3] = Math.round(alpha * 255);
      }

      const maskCtx = this.mask.getContext("2d")!;

      maskCtx.putImageData(this.maskImage, 0, 0);

      // Blur menggunakan canvas lebih kecil
      // untuk mengurangi beban komputasi
      const bw = Math.max(1, Math.round(width / 3));
      const bh = Math.max(1, Math.round(height / 3));

      if (
        this.background.width !== bw ||
        this.background.height !== bh
      ) {
        this.background.width = bw;
        this.background.height = bh;
      }

      const bg = this.background.getContext("2d")!;

      bg.clearRect(0, 0, bw, bh);

      bg.save();
      bg.filter = `blur(${blur / 3}px)`;

      bg.drawImage(source, 0, 0, bw, bh);

      bg.restore();

      // Render blurred background
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(this.background, 0, 0, width, height);

      // Extract sharp foreground
      const fg = this.foreground.getContext("2d")!;

      fg.clearRect(0, 0, width, height);

      fg.globalCompositeOperation = "source-over";
      fg.drawImage(source, 0, 0, width, height);

      fg.globalCompositeOperation = "destination-in";
      fg.drawImage(this.mask, 0, 0, width, height);

      fg.globalCompositeOperation = "source-over";

      // Combine foreground and background
      ctx.drawImage(this.foreground, 0, 0);

      rendered = true;
    };

    if (isPhoto) {
      segmenter.segment(this.input, composite);
    } else {
      const timestamp = Math.max(
        performance.now(),
        this.lastTimestamp + 1
      );

      this.lastTimestamp = timestamp;

      segmenter.segmentForVideo(
        this.input,
        timestamp,
        composite
      );
    }

    return rendered;
  }
}
