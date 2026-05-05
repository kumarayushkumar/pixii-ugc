"use client";

import { useEffect, useRef, useState } from "react";
import { STATUS_POLL_INTERVAL_MS, UPLOAD_MAX_BYTES } from "@/lib/constants";

interface JobState {
  id: string;
  step: string;
  progress: number;
  message: string;
  videoUrl?: string;
  storyboard?: {
    productName: string;
    persona: string;
    hook: string;
    shots: { index: number; voiceover: string; visual: string }[];
  };
  error?: string;
}

interface OutputFile {
  name: string;
  size: number;
  mtime: number;
}

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [productName, setProductName] = useState("");
  const [productDesc, setProductDesc] = useState("");
  const [job, setJob] = useState<JobState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [gallery, setGallery] = useState<OutputFile[]>([]);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  async function loadGallery() {
    try {
      const r = await fetch("/api/outputs");
      const data = (await r.json()) as { files: OutputFile[] };
      setGallery(data.files);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadGallery();
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    setFile(f);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(f ? URL.createObjectURL(f) : null);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !productName.trim()) return;

    setSubmitting(true);
    setJob(null);

    const fd = new FormData();
    fd.append("image", file);
    fd.append("productName", productName);
    if (productDesc) fd.append("productDescription", productDesc);

    const res = await fetch("/api/generate", { method: "POST", body: fd });
    const data = (await res.json()) as { id: string };
    setSubmitting(false);

    pollRef.current = setInterval(async () => {
      const s = await fetch(`/api/status/${data.id}`).then((r) => r.json());
      setJob(s);
      if (s.step === "done" || s.step === "error") {
        if (pollRef.current) clearInterval(pollRef.current);
        if (s.step === "done") loadGallery();
      }
    }, STATUS_POLL_INTERVAL_MS);
  }

  const inProgress = job && job.step !== "done" && job.step !== "error";
  const tooBig = file ? file.size > UPLOAD_MAX_BYTES : false;

  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <header className="mb-12">
        <div className="text-xs uppercase tracking-widest text-emerald-400">
          Pixie UGC
        </div>
        <h1 className="mt-2 text-4xl font-semibold">
          Photo → 30-second UGC video
        </h1>
        <p className="mt-3 text-zinc-400">
          Upload a product photo. We write the script, generate the keyframes,
          animate the clips, and stitch a vertical 30-second video with
          voiceover and captions.
        </p>
      </header>

      <form onSubmit={onSubmit} className="space-y-6">
        <div>
          <label className="block text-sm font-medium mb-2">Product photo</label>
          <input
            type="file"
            accept="image/*"
            onChange={onFileChange}
            required
            className="block w-full text-sm text-zinc-300 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-emerald-500 file:text-zinc-950 hover:file:bg-emerald-400 file:cursor-pointer cursor-pointer"
          />
          {previewUrl && (
            <div className="mt-3">
              <img
                src={previewUrl}
                alt="preview"
                className="h-48 w-auto rounded-lg border border-zinc-800"
              />
            </div>
          )}
          {file && (
            <p
              className={`mt-2 text-xs ${
                tooBig ? "text-red-400" : "text-zinc-500"
              }`}
            >
              {(file.size / 1024 / 1024).toFixed(1)} MB
              {tooBig &&
                ` — too large (max ${UPLOAD_MAX_BYTES / 1024 / 1024} MB)`}
            </p>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium mb-2">Product name</label>
          <input
            type="text"
            value={productName}
            onChange={(e) => setProductName(e.target.value)}
            placeholder="e.g. Magnesium Glycinate Sleep Gummies"
            required
            className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-4 py-2 text-sm focus:border-emerald-500 outline-none"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-2">
            Description <span className="text-zinc-500">(optional)</span>
          </label>
          <textarea
            value={productDesc}
            onChange={(e) => setProductDesc(e.target.value)}
            placeholder="What it does, who it's for, key benefit"
            rows={3}
            className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-4 py-2 text-sm focus:border-emerald-500 outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting || !file || !productName || !!inProgress || tooBig}
          className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold py-3 transition"
        >
          {submitting
            ? "Starting…"
            : inProgress
              ? "Generating…"
              : "Generate 30-second video"}
        </button>
      </form>

      {job && (
        <section className="mt-12">
          {job.error && (
            <div className="rounded-lg border border-red-900 bg-red-950/40 p-4 text-sm text-red-200">
              <div>{friendlyError(job.error)}</div>
              {friendlyError(job.error) !== job.error && (
                <details className="mt-2 text-xs text-red-300/70">
                  <summary className="cursor-pointer">Technical details</summary>
                  <pre className="mt-2 whitespace-pre-wrap break-words">
                    {job.error}
                  </pre>
                </details>
              )}
            </div>
          )}

          {!job.error && (
            <>
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="font-medium uppercase tracking-wide text-zinc-400">
                  {job.step}
                </span>
                <span className="text-zinc-500">
                  {Math.round((job.progress ?? 0) * 100)}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded bg-zinc-900">
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${(job.progress ?? 0) * 100}%` }}
                />
              </div>
              <p className="mt-2 text-sm text-zinc-400">{job.message}</p>

              {job.storyboard && (
                <div className="mt-8 rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
                  <div className="text-xs uppercase tracking-widest text-zinc-500 mb-2">
                    Storyboard
                  </div>
                  <div className="text-sm text-zinc-300 mb-3">
                    <span className="text-zinc-500">Persona:</span>{" "}
                    {job.storyboard.persona}
                  </div>
                  <ol className="space-y-2 text-sm">
                    {job.storyboard.shots.map((s) => (
                      <li key={s.index} className="flex gap-3">
                        <span className="font-mono text-zinc-500 shrink-0">
                          {s.index}.
                        </span>
                        <span>"{s.voiceover}"</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {job.videoUrl && (
                <div className="mt-8">
                  <video
                    src={job.videoUrl}
                    controls
                    autoPlay
                    className="mx-auto h-[600px] rounded-lg border border-zinc-800"
                  />
                  <div className="mt-3 text-center">
                    <a
                      href={job.videoUrl}
                      download
                      className="text-sm text-emerald-400 hover:underline"
                    >
                      Download MP4
                    </a>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {gallery.length > 0 && (
        <section className="mt-16 border-t border-zinc-800 pt-10">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-lg font-semibold">Recent generations</h2>
            <span className="text-xs text-zinc-500">
              {gallery.length} {gallery.length === 1 ? "video" : "videos"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {gallery.map((f) => (
              <div
                key={f.name}
                className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900/40"
              >
                <video
                  src={`/outputs/${f.name}`}
                  controls
                  preload="metadata"
                  playsInline
                  className="block h-72 w-full bg-black object-contain"
                />
                <div className="flex items-center justify-between px-3 py-2 text-xs text-zinc-500">
                  <span>{new Date(f.mtime).toLocaleString()}</span>
                  <a
                    href={`/outputs/${f.name}`}
                    download
                    className="text-emerald-400 hover:underline"
                  >
                    Download
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

function friendlyError(err: string): string {
  if (/safety filter|raiMediaFiltered/i.test(err)) {
    return "Some shots were blocked by Veo's content filter. Try a different product framing or description.";
  }
  if (/RESOURCE_EXHAUSTED|quota|rate.?limit|429/i.test(err)) {
    return "Hit a daily quota — please try again in a few hours.";
  }
  if (/401|unauthorized|invalid.?api.?key/i.test(err)) {
    return "API auth issue — admin should check the keys.";
  }
  if (/timed out|ETIMEDOUT/i.test(err)) {
    return "A step timed out. The video providers were slow — try again.";
  }
  return err;
}
