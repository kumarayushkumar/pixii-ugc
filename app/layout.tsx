import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pixie UGC — Photo to 30s Video",
  description: "Paste a product photo, get a 30-second 'person using it' video.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-zinc-950 text-zinc-100 antialiased">{children}</body>
    </html>
  );
}
