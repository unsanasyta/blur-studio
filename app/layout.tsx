import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Blur Studio",
  description:
    "Automatic photo, video, and real-time webcam background blur using MediaPipe.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}