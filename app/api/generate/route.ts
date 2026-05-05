import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createJob, fail, setStep, setStoryboard, complete, getJob } from "@/lib/jobs";
import { runPipeline } from "@/lib/pipeline";
import { ALLOWED_UPLOAD_MIME, UPLOAD_MAX_BYTES } from "@/lib/constants";

export const runtime = "nodejs";
// NOTE: must be a literal — Next.js parses route configs statically and rejects identifiers.
// Mirror lib/constants.ts:GENERATE_MAX_DURATION_SECONDS.
export const maxDuration = 800;

export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get("image");
  const productName = String(form.get("productName") ?? "").trim();
  const productDescription = (form.get("productDescription") as string | null) ?? undefined;

  if (!(file instanceof File) || !productName) {
    return NextResponse.json(
      { error: "image and productName are required" },
      { status: 400 },
    );
  }

  if (file.size > UPLOAD_MAX_BYTES) {
    return NextResponse.json(
      { error: `Image must be under ${UPLOAD_MAX_BYTES / 1024 / 1024} MB` },
      { status: 413 },
    );
  }

  if (!(ALLOWED_UPLOAD_MIME as readonly string[]).includes(file.type)) {
    return NextResponse.json(
      { error: "Image must be JPEG, PNG, or WebP" },
      { status: 415 },
    );
  }

  const job = createJob();

  // Save uploaded image to tmp/<jobId>/product.<ext>
  const cwd = process.cwd();
  const workDir = path.join(cwd, "tmp", job.id);
  const outputDir = path.join(cwd, "public", "outputs");
  await fs.mkdir(workDir, { recursive: true });
  const ext =
    file.type === "image/png"
      ? ".png"
      : file.type === "image/webp"
        ? ".webp"
        : ".jpg";
  const productImagePath = path.join(workDir, `product${ext}`);
  const buf = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(productImagePath, buf);

  // Fire-and-forget the pipeline; status endpoint reports progress
  runPipeline({
    jobId: job.id,
    productImagePath,
    productName,
    productDescription,
    outputDir,
    workDir,
    onProgress: (p) =>
      setStep(job.id, p.step, p.progress, p.message),
    onStoryboard: (s) => setStoryboard(job.id, s),
  })
    .then(() => {
      const cur = getJob(job.id);
      if (!cur) return;
      complete(job.id, `/outputs/${job.id}.mp4`);
    })
    .catch((e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e);
      fail(job.id, msg);
    })
    .finally(async () => {
      // Final MP4 lives in public/outputs — wipe the intermediate keyframes/clips/audio.
      try {
        await fs.rm(workDir, { recursive: true, force: true });
      } catch {
        // best-effort cleanup
      }
    });

  return NextResponse.json({ id: job.id });
}
