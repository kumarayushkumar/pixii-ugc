import { promises as fs } from "node:fs";
import path from "node:path";
import type { Storyboard } from "./types";
import { generateStoryboard } from "./storyboard";
import { generateKeyframes, imageFileToPart } from "./clients/gemini";
import { generateAllClips } from "./clients/veo";
import { synthesizeVoiceover } from "./clients/voiceover";
import { VEO_ALLOWED_DURATIONS } from "./constants";
import { transcribeWords } from "./clients/whisper";
import { concatClipsAndAddVoice } from "./ffmpeg";

export interface PipelineProgress {
  step:
    | "storyboard"
    | "keyframes"
    | "video"
    | "voiceover"
    | "captions"
    | "stitch"
    | "done";
  progress: number;
  message: string;
}

export interface PipelineInput {
  jobId: string;
  productImagePath: string;
  productName: string;
  productDescription?: string;
  outputDir: string;
  workDir: string;
  onProgress?: (p: PipelineProgress) => void;
  onStoryboard?: (s: Storyboard) => void;
}

export interface PipelineOutput {
  videoPath: string;
  storyboard: Storyboard;
}

export async function runPipeline(input: PipelineInput): Promise<PipelineOutput> {
  const {
    jobId,
    productImagePath,
    productName,
    productDescription,
    outputDir,
    workDir,
    onProgress,
    onStoryboard,
  } = input;

  await fs.mkdir(outputDir, { recursive: true });
  await fs.mkdir(workDir, { recursive: true });

  // Step 1 — Storyboard
  onProgress?.({ step: "storyboard", progress: 0.05, message: "Writing storyboard…" });
  const productPart = await imageFileToPart(productImagePath);
  const storyboard = await generateStoryboard({
    productName,
    productDescription,
    productImageBase64: productPart.data,
    productImageMime: productPart.mimeType,
  });
  onStoryboard?.(storyboard);
  await fs.writeFile(
    path.join(workDir, "storyboard.json"),
    JSON.stringify(storyboard, null, 2),
  );

  // Step 2 — Keyframes (Nano Banana)
  onProgress?.({ step: "keyframes", progress: 0.15, message: "Generating keyframes (1/6)…" });
  const keyframeDir = path.join(workDir, "keyframes");
  const keyframePaths = await generateKeyframes({
    storyboard,
    productImage: productPart,
    outDir: keyframeDir,
    onProgress: (i, total) =>
      onProgress?.({
        step: "keyframes",
        progress: 0.15 + (0.15 * i) / total,
        message: `Generating keyframes (${i}/${total})…`,
      }),
  });

  // Compute per-shot clip durations once — used by both Veo and the stitcher.
  const clipDurations = storyboard.shots.map((s) =>
    clampVeoDuration(s.durationSeconds),
  );

  // Step 3 — Video clips (Veo 3)
  onProgress?.({ step: "video", progress: 0.32, message: "Animating clips (1/6)… (~1 min each)" });
  const clipDir = path.join(workDir, "clips");
  const clipPaths = await generateAllClips({
    keyframePaths,
    motions: storyboard.shots.map((s) => s.motion),
    durations: clipDurations,
    outDir: clipDir,
    onProgress: (i, total) =>
      onProgress?.({
        step: "video",
        progress: 0.32 + (0.45 * i) / total,
        message: `Animating clips (${i}/${total})…`,
      }),
  });

  // Step 4 — Voiceover (single take across all 6 lines so cadence flows naturally
  // and there are no audible cuts between shots).
  onProgress?.({ step: "voiceover", progress: 0.78, message: "Recording voiceover…" });
  const fullScript = storyboard.shots
    .map((s) => s.voiceover.trim())
    .filter(Boolean)
    .join(" ");
  const voicePath = path.join(workDir, "voice.mp3");
  await synthesizeVoiceover({ text: fullScript, outPath: voicePath });

  // Step 5 — Captions (skipped — re-enable when we wire Whisper back in)
  const captions: Awaited<ReturnType<typeof transcribeWords>> = [];
  onProgress?.({
    step: "captions",
    progress: 0.88,
    message: "Skipping captions",
  });

  // Step 6 — Stitch: concat the silent clips, then mix voiceover on top.
  onProgress?.({ step: "stitch", progress: 0.93, message: "Stitching final video…" });
  const finalPath = path.join(outputDir, `${jobId}.mp4`);
  await concatClipsAndAddVoice({
    clipPaths,
    audioPath: voicePath,
    clipDurations,
    captions,
    outPath: finalPath,
    workDir: path.join(workDir, "stitch"),
  });

  onProgress?.({ step: "done", progress: 1, message: "Done" });
  return { videoPath: finalPath, storyboard };
}

// Veo 3 image_to_video only supports 4, 6, or 8 second clips.
// Round 5s shots up to 6s so the total stays ~30s (6×6=36) rather than 24s.
function clampVeoDuration(s: number): (typeof VEO_ALLOWED_DURATIONS)[number] {
  if (s <= 4) return 4;
  if (s <= 7) return 6;
  return 8;
}
