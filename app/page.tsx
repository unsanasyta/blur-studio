
"use client";

import { useEffect, useRef, useState } from "react";
import type { ImageSegmenter } from "@mediapipe/tasks-vision";

import {
  Aperture,
  Camera,
  Film,
  ImageIcon,
  Download,
  Upload,
  Square,
  Circle,
  Loader2,
  AlertCircle,
  X,
} from "lucide-react";

import {
  createSegmenter,
  BokehRenderer,
} from "../lib/bokeh";

type Mode = "photo" | "video" | "webcam";

const modes = [
  { value: "photo", label: "Photo", icon: ImageIcon },
  { value: "video", label: "Video", icon: Film },
  { value: "webcam", label: "Webcam", icon: Camera },
] as const;

export default function Home() {
  const [mode, setMode] = useState<Mode>("photo");
  const [blur, setBlur] = useState(15);
  const [fps, setFps] = useState(0);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(false);
  const [recording, setRecording] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [fileName, setFileName] = useState("");

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const photoRef = useRef<HTMLImageElement | null>(null);
  const segmenterRef = useRef<ImageSegmenter | null>(null);
  const rendererRef = useRef<BokehRenderer | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  const rafRef = useRef(0);
  const urlRef = useRef("");
  const blurRef = useRef(15);

  // =========================
  // INITIALIZE AI
  // =========================

  async function initialize(isPhoto = false) {
    setStatus("Loading MediaPipe AI model...");

    const runningMode = isPhoto ? "IMAGE" : "VIDEO";

    if (!segmenterRef.current) {
      segmenterRef.current =
        await createSegmenter(runningMode);

      console.log(
        "Model labels:",
        segmenterRef.current.getLabels()
      );
    } else {
      await segmenterRef.current.setOptions({
        runningMode,
      });
    }

    if (!rendererRef.current) {
      rendererRef.current = new BokehRenderer();
    }

    rendererRef.current.reset();

    setStatus("AI model ready");
  }

  // =========================
  // STOP RECORDING
  // =========================

  function stopRecording() {
    const recorder = recorderRef.current;

    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }

    setRecording(false);
  }

  // =========================
  // RESET MEDIA
  // =========================

  function resetMedia() {
    cancelAnimationFrame(rafRef.current);

    stopRecording();

    streamRef.current?.getTracks().forEach(
      (track) => track.stop()
    );

    streamRef.current = null;

    const video = videoRef.current;

    if (video) {
      video.pause();
      video.srcObject = null;
      video.removeAttribute("src");
      video.load();
    }

    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = "";
    }

    const canvas = canvasRef.current;

    if (canvas) {
      canvas.getContext("2d")?.clearRect(
        0,
        0,
        canvas.width,
        canvas.height
      );
    }

    rendererRef.current?.reset();

    photoRef.current = null;

    if (fileRef.current) {
      fileRef.current.value = "";
    }

    setPhotoUrl("");
    setFileName("");
    setActive(false);
    setFps(0);
    setStatus("");
  }

  // =========================
  // PHOTO PROCESSING
  // =========================

  function renderPhoto() {
    if (
      !photoRef.current ||
      !canvasRef.current ||
      !segmenterRef.current ||
      !rendererRef.current
    ) {
      return;
    }

    rendererRef.current.render(
      photoRef.current,
      canvasRef.current,
      segmenterRef.current,
      blurRef.current,
      true
    );
  }

  // =========================
  // REAL-TIME VIDEO LOOP
  // =========================

  function startRenderLoop() {
    cancelAnimationFrame(rafRef.current);

    let lastVideoTime = -1;
    let frameCount = 0;
    let lastFpsTime = performance.now();

    const loop = () => {
      try {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        const segmenter = segmenterRef.current;
        const renderer = rendererRef.current;

        if (
          video &&
          canvas &&
          segmenter &&
          renderer &&
          video.readyState >= 2 &&
          video.currentTime !== lastVideoTime
        ) {
          lastVideoTime = video.currentTime;

          const success = renderer.render(
            video,
            canvas,
            segmenter,
            blurRef.current
          );

          if (success) {
            frameCount++;
          }
        }

        const now = performance.now();

        if (now - lastFpsTime >= 1000) {
          setFps(
            Math.round(
              (frameCount * 1000) /
                (now - lastFpsTime)
            )
          );

          frameCount = 0;
          lastFpsTime = now;
        }

        rafRef.current = requestAnimationFrame(loop);
      } catch (err) {
        cancelAnimationFrame(rafRef.current);

        resetMedia();
        setError(`Rendering failed: ${String(err)}`);

        console.error(err);
      }
    };

    rafRef.current = requestAnimationFrame(loop);
  }

  // =========================
  // UPLOAD PHOTO / VIDEO
  // =========================

  async function uploadFile(file?: File) {
    if (!file) return;

    resetMedia();

    setLoading(true);
    setError("");
    setFileName(file.name);
    setStatus("Preparing file...");

    const url = URL.createObjectURL(file);
    urlRef.current = url;

    try {
      console.log("File selected:", file.name);

      if (mode === "photo") {
        const image = new Image();

        image.src = url;

        await image.decode();

        photoRef.current = image;

        // Tampilkan gambar asli sebelum load AI
        setPhotoUrl(url);

        await initialize(true);

        setStatus("Generating photo blur...");

        renderPhoto();

        setActive(true);
        setStatus("Photo processed successfully");
      } else {
        const video = videoRef.current;

        if (!video) {
          throw new Error("Video element not found.");
        }

        video.src = url;
        video.load();

        await initialize(false);

        setStatus("Processing video...");

        await video.play();

        setActive(true);

        startRenderLoop();

        setStatus("Video processing active");
      }
    } catch (err) {
      console.error(err);

      resetMedia();

      setError(
        `Processing failed: ${String(err)}`
      );
    } finally {
      setLoading(false);
    }
  }

  // =========================
  // WEBCAM
  // =========================

  async function startCamera() {
    resetMedia();

    setLoading(true);
    setError("");

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Camera requires localhost or HTTPS."
        );
      }

      setStatus("Requesting camera permission...");

      const stream =
        await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30, max: 30 },
            facingMode: "user",
          },
          audio: false,
        });

      streamRef.current = stream;

      const video = videoRef.current;

      if (!video) {
        throw new Error("Camera preview not found.");
      }

      video.srcObject = stream;

      await video.play();

      await initialize(false);

      setActive(true);

      startRenderLoop();

      setStatus("Live camera active");
    } catch (err) {
      console.error(err);

      resetMedia();

      setError(`Camera failed: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  // =========================
  // MODE & BLUR SETTINGS
  // =========================

  function changeMode(value: Mode) {
    if (value === mode || loading) return;

    resetMedia();

    setMode(value);
    setError("");
  }

  function changeBlur(value: number) {
    setBlur(value);
    blurRef.current = value;

    if (!active || loading) return;

    try {
      if (mode === "photo") {
        renderPhoto();
      } else if (
        videoRef.current?.paused &&
        rendererRef.current &&
        segmenterRef.current &&
        canvasRef.current
      ) {
        rendererRef.current.render(
          videoRef.current,
          canvasRef.current,
          segmenterRef.current,
          value
        );
      }
    } catch (err) {
      setError(String(err));
    }
  }

  // =========================
  // DOWNLOAD PHOTO
  // =========================

  function downloadPhoto() {
    const canvas = canvasRef.current;

    if (!canvas || !active) return;

    canvas.toBlob((blob) => {
      if (!blob) return;

      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");

      link.href = url;
      link.download = "blur-photo.png";
      link.click();

      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 1000);
    }, "image/png");
  }

  // =========================
  // RECORD VIDEO RESULT
  // =========================

  async function startRecording() {
    const canvas = canvasRef.current;

    if (!canvas || !active || recording) return;

    let stream: MediaStream | null = null;

    try {
      if (
        typeof MediaRecorder === "undefined" ||
        !canvas.captureStream
      ) {
        throw new Error(
          "Recording is unsupported in this browser."
        );
      }

      const mimeType = [
        "video/mp4",
        "video/webm;codecs=vp8",
        "video/webm",
      ].find((type) =>
        MediaRecorder.isTypeSupported(type)
      );

      const video = videoRef.current;

      if (mode === "video" && video) {
        // Mulai export dari awal video
        video.pause();

        if (video.currentTime !== 0) {
          const seek = new Promise<void>((resolve) => {
            video.addEventListener(
              "seeked",
              () => resolve(),
              { once: true }
            );
          });

          video.currentTime = 0;
          await seek;
        }

        rendererRef.current?.reset();

        if (
          rendererRef.current &&
          segmenterRef.current
        ) {
          rendererRef.current.render(
            video,
            canvas,
            segmenterRef.current,
            blurRef.current
          );
        }
      }

      stream = canvas.captureStream(30);

      const recorder = new MediaRecorder(
        stream,
        mimeType
          ? {
              mimeType,
              videoBitsPerSecond: 2500000,
            }
          : undefined
      );

      const capture = stream;
      const chunks: Blob[] = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onstop = () => {
        const type = recorder.mimeType || "video/webm";

        const blob = new Blob(chunks, { type });

        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);

          const link =
            document.createElement("a");

          link.href = url;

          link.download = type.includes("mp4")
            ? "blur-result.mp4"
            : "blur-result.webm";

          link.click();

          setTimeout(() => {
            URL.revokeObjectURL(url);
          }, 1000);
        }

        capture.getTracks().forEach(
          (track) => track.stop()
        );

        setRecording(false);
        setStatus("Recording completed");
      };

      recorderRef.current = recorder;

      recorder.start(1000);

      setRecording(true);
      setStatus("Recording blur result...");

      if (mode === "video" && video) {
        await video.play();
      }
    } catch (err) {
      stopRecording();

      stream?.getTracks().forEach(
        (track) => track.stop()
      );

      setError(String(err));
    }
  }

  // =========================
  // RESOURCE CLEANUP
  // =========================

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);

      streamRef.current?.getTracks().forEach(
        (track) => track.stop()
      );

      if (
        recorderRef.current &&
        recorderRef.current.state !== "inactive"
      ) {
        recorderRef.current.stop();
      }

      segmenterRef.current?.close();
      segmenterRef.current = null;

      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
      }
    };
  }, []);

  // =========================
  // USER INTERFACE
  // =========================

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <div className="mx-auto max-w-7xl px-5 py-10">

        {/* HEADER */}
        <header className="mb-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="rounded-2xl bg-white p-3 text-black">
              <Aperture size={28} />
            </div>

            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                Blur Studio
              </h1>

              <p className="text-sm text-neutral-400">
                Automatic AI background blur
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-full border border-neutral-800 px-4 py-2 text-xs text-neutral-400">
            <span className="h-2 w-2 rounded-full bg-green-500" />
            Local processing
          </div>
        </header>

        {/* MODE SELECTOR */}
        <div className="mb-6 flex flex-wrap gap-2">
          {modes.map(({ value, label, icon: Icon }) => (
            <button
              type="button"
              key={value}
              disabled={loading || recording}
              onClick={() => changeMode(value)}
              className={`flex cursor-pointer items-center gap-2 rounded-xl px-5 py-3 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                mode === value
                  ? "bg-white text-black"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <Icon size={18} />
              {label}
            </button>
          ))}
        </div>

        {/* HIDDEN FILE INPUT */}
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          accept={
            mode === "photo"
              ? "image/*"
              : "video/*"
          }
          disabled={loading || recording}
          onChange={(event) => {
            const file = event.target.files?.[0];

            event.target.value = "";

            if (file) {
              void uploadFile(file);
            }
          }}
        />

        {/* PREVIEW */}
        <div className="grid gap-4 md:grid-cols-2">

          {/* ORIGINAL */}
          <section className="overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-900">
            <div className="flex items-center justify-between border-b border-neutral-800 p-4">
              <span className="text-sm font-medium">
                Original
              </span>

              {active && (
                <button
                  type="button"
                  onClick={resetMedia}
                  className="cursor-pointer text-neutral-400 hover:text-white"
                >
                  <X size={18} />
                </button>
              )}
            </div>

            <div className="relative aspect-video overflow-hidden">

              {/* VIDEO ELEMENT */}
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                controls={mode === "video"}
                onEnded={stopRecording}
                className={`h-full w-full object-contain ${
                  mode === "photo"
                    ? "hidden"
                    : "block"
                }`}
              />

              {/* PHOTO PREVIEW */}
              {mode === "photo" && photoUrl && (
                <img
                  src={photoUrl}
                  alt="Original photo"
                  className="h-full w-full object-contain"
                />
              )}

              {/* CLICKABLE UPLOAD AREA */}
              {!active &&
                !loading &&
                mode !== "webcam" && (
                  <button
                    type="button"
                    onClick={() =>
                      fileRef.current?.click()
                    }
                    className="absolute inset-0 flex cursor-pointer flex-col items-center justify-center gap-3 bg-neutral-900 transition hover:bg-neutral-800"
                  >
                    <div className="rounded-2xl bg-neutral-800 p-4">
                      <Upload size={28} />
                    </div>

                    <span className="font-medium">
                      Click to upload {mode}
                    </span>

                    <span className="text-xs text-neutral-500">
                      {mode === "photo"
                        ? "JPG, PNG, WEBP"
                        : "MP4, MOV, WEBM"}
                    </span>
                  </button>
                )}

              {/* CLICKABLE CAMERA AREA */}
              {!active &&
                !loading &&
                mode === "webcam" && (
                  <button
                    type="button"
                    onClick={startCamera}
                    className="absolute inset-0 flex cursor-pointer flex-col items-center justify-center gap-3 bg-neutral-900 transition hover:bg-neutral-800"
                  >
                    <div className="rounded-2xl bg-neutral-800 p-4">
                      <Camera size={30} />
                    </div>

                    <span>Click to start camera</span>

                    <span className="text-xs text-neutral-500">
                      Camera permission required
                    </span>
                  </button>
                )}
            </div>
          </section>

          {/* RESULT */}
          <section className="overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-900">

            <div className="flex items-center justify-between border-b border-neutral-800 p-4">

              <span className="text-sm font-medium">
                Blur Result
              </span>

              {active && mode !== "photo" && (
                <span className="rounded-full bg-green-500/10 px-3 py-1 text-xs text-green-400">
                  {fps} FPS
                </span>
              )}
            </div>

            <div className="relative aspect-video overflow-hidden">

              <canvas
                ref={canvasRef}
                className="h-full w-full object-contain"
              />

              {!active && !loading && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-neutral-500">
                  <Aperture size={36} />
                  <span className="text-sm">
                    Your result will appear here
                  </span>
                </div>
              )}

              {loading && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-neutral-900/90">
                  <Loader2
                    size={30}
                    className="animate-spin"
                  />

                  <span className="text-sm text-neutral-300">
                    {status || "Processing..."}
                  </span>
                </div>
              )}

              {recording && (
                <div className="absolute left-4 top-4 flex items-center gap-2 rounded-full bg-red-600 px-3 py-1 text-xs">
                  <Circle
                    size={8}
                    fill="currentColor"
                  />
                  REC
                </div>
              )}
            </div>
          </section>
        </div>

        {/* SETTINGS */}
        <section className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900 p-6">

          <div className="mb-3 flex justify-between">
            <label
              htmlFor="blur-intensity"
              className="text-sm font-medium"
            >
              Blur Intensity
            </label>

            <span className="text-sm text-neutral-400">
              {blur}
            </span>
          </div>

          <input
            id="blur-intensity"
            type="range"
            min={0}
            max={50}
            step={1}
            value={blur}
            onChange={(event) =>
              changeBlur(Number(event.target.value))
            }
            className="w-full cursor-pointer accent-white"
          />

          <div className="mt-2 flex justify-between text-xs text-neutral-500">
            <span>No blur</span>
            <span>Strong blur</span>
          </div>

          {/* ACTION BUTTONS */}
          <div className="mt-6 flex flex-wrap items-center gap-3">

            {mode !== "webcam" && (
              <button
                type="button"
                disabled={loading || recording}
                onClick={() => fileRef.current?.click()}
                className="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-medium text-black hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Upload size={17} />

                {mode === "photo"
                  ? "Upload Photo"
                  : "Upload Video"}
              </button>
            )}

            {mode === "webcam" && (
              <button
                type="button"
                disabled={loading}
                onClick={
                  active
                    ? resetMedia
                    : startCamera
                }
                className="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-medium text-black hover:bg-neutral-200 disabled:opacity-50"
              >
                <Camera size={17} />

                {active
                  ? "Stop Camera"
                  : "Start Camera"}
              </button>
            )}

            {active && mode === "photo" && (
              <button
                type="button"
                onClick={downloadPhoto}
                className="flex cursor-pointer items-center gap-2 rounded-xl border border-neutral-700 px-5 py-3 text-sm hover:bg-neutral-800"
              >
                <Download size={17} />
                Download Photo
              </button>
            )}

            {active && mode !== "photo" && (
              <button
                type="button"
                onClick={
                  recording
                    ? stopRecording
                    : startRecording
                }
                className="flex cursor-pointer items-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-sm font-medium text-white hover:bg-red-500"
              >
                {recording ? (
                  <Square size={16} />
                ) : (
                  <Circle size={16} />
                )}

                {recording
                  ? "Stop & Download"
                  : mode === "video"
                    ? "Export Video"
                    : "Record Webcam"}
              </button>
            )}

            {fileName && (
              <span className="text-xs text-neutral-500">
                {fileName}
              </span>
            )}
          </div>

          {/* STATUS */}
          {status && (
            <div className="mt-5 flex items-center gap-2 text-sm text-neutral-400">
              {loading && (
                <Loader2
                  size={16}
                  className="animate-spin"
                />
              )}

              {status}
            </div>
          )}

          {/* ERROR */}
          {error && (
            <div className="mt-5 flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400">
              <AlertCircle
                size={20}
                className="shrink-0"
              />

              <div className="break-all">
                {error}
              </div>
            </div>
          )}

        </section>

        {/* FOOTER */}
        <footer className="mt-8 flex flex-wrap justify-between gap-3 text-xs text-neutral-500">
          <span>
            Powered by MediaPipe Human Segmentation
          </span>

          <span>
            All media is processed locally in your browser.
          </span>
        </footer>

      </div>
    </main>
  );
}
