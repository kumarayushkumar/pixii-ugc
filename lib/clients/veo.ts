import { GoogleAuth } from "google-auth-library";
import ffmpeg from "fluent-ffmpeg";
import { promises as fs } from "node:fs";
import path from "node:path";
import { env, ensureGcpCreds } from "../env";
import {
  STATIC_CLIP_MAX_ZOOM,
  STATIC_CLIP_ZOOM_RATE,
  VEO_MAX_POLL_ATTEMPTS,
  VEO_MODEL,
  VEO_POLL_INTERVAL_MS,
  VIDEO_FPS,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
} from "../constants";

function endpoint(): { project: string; location: string; baseUrl: string } {
  const project = env.GCP_PROJECT_ID;
  const location = env.GCP_LOCATION;
  const baseUrl = `https://${location}-aiplatform.googleapis.com/v1/projects/${project}/locations/${location}/publishers/google/models/${VEO_MODEL}`;
  return { project, location, baseUrl };
}

async function getAccessToken(): Promise<string> {
  await ensureGcpCreds();
  const auth = new GoogleAuth({
    scopes: ["https://www.googleapis.com/auth/cloud-platform"],
  });
  const client = await auth.getClient();
  const { token } = await client.getAccessToken();
  if (!token) throw new Error("Failed to obtain Vertex AI access token");
  return token;
}

interface VeoStartResponse {
  name: string;
}

interface VideoBlob {
  bytesBase64Encoded?: string;
  uri?: string;
  gcsUri?: string;
  raiFilteredReason?: string;
}

interface VeoOpResponse {
  name: string;
  done?: boolean;
  error?: { code: number; message: string };
  response?: {
    // Newer Vertex Veo response shape
    videos?: VideoBlob[];
    // Predict-style response
    predictions?: Array<VideoBlob & { video?: VideoBlob }>;
    // Older nested response shape
    generateVideoResponse?: {
      generatedSamples?: Array<{ video?: VideoBlob }>;
    };
    // Fallback for any other shape
    raiMediaFilteredCount?: number;
    raiMediaFilteredReasons?: string[];
  };
}

// Hard constraint stitched onto every motion prompt: keep the subject's mouth still
// since voiceover is added afterwards and unsynced lip movement breaks the illusion.
const SILENT_SUBJECT_SUFFIX =
  " The subject is completely silent — mouth closed, lips still, NOT speaking, NOT moving lips, NOT mouthing words, NOT addressing the camera. Only subtle non-verbal expression (soft smile, raised eyebrow, head turn, hand gesture).";

const VEO_NEGATIVE_PROMPT =
  "talking, speaking, mouth open, lip sync, mouth moving, mouthing words, addressing camera, talking head, lips parting, teeth showing while speaking";

async function startGeneration(args: {
  imageBase64: string;
  imageMime: string;
  prompt: string;
  durationSeconds: number;
}): Promise<string> {
  const { baseUrl } = endpoint();
  const token = await getAccessToken();

  const body = {
    instances: [
      {
        prompt: args.prompt + SILENT_SUBJECT_SUFFIX,
        image: {
          bytesBase64Encoded: args.imageBase64,
          mimeType: args.imageMime,
        },
      },
    ],
    parameters: {
      aspectRatio: "9:16",
      durationSeconds: args.durationSeconds,
      sampleCount: 1,
      personGeneration: "allow_adult",
      generateAudio: false,
      negativePrompt: VEO_NEGATIVE_PROMPT,
    },
  };

  const res = await fetch(`${baseUrl}:predictLongRunning`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Veo start failed (${res.status}): ${text}`);
  }
  const data = (await res.json()) as VeoStartResponse;
  return data.name;
}

async function pollOperation(opName: string): Promise<VeoOpResponse> {
  const { baseUrl } = endpoint();
  const token = await getAccessToken();

  for (let i = 0; i < VEO_MAX_POLL_ATTEMPTS; i++) {
    const res = await fetch(`${baseUrl}:fetchPredictOperation`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ operationName: opName }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Veo poll failed (${res.status}): ${text}`);
    }
    const op = (await res.json()) as VeoOpResponse;
    if (op.done) {
      if (op.error) {
        throw new Error(`Veo op error: ${op.error.message}`);
      }
      return op;
    }
    await new Promise((r) => setTimeout(r, VEO_POLL_INTERVAL_MS));
  }
  throw new Error("Veo operation timed out after 10 minutes");
}

const SAFE_FALLBACK_PROMPT =
  "Gentle handheld camera movement, soft natural light, subtle subject motion, calm ambient atmosphere.";

export async function generateClip(args: {
  keyframePath: string;
  prompt: string;
  durationSeconds: number;
  outPath: string;
}): Promise<string> {
  const buf = await fs.readFile(args.keyframePath);
  const imageBase64 = buf.toString("base64");
  const imageMime = args.keyframePath.endsWith(".jpg") ? "image/jpeg" : "image/png";

  let opName = await startGeneration({
    imageBase64,
    imageMime,
    prompt: args.prompt,
    durationSeconds: args.durationSeconds,
  });

  let op = await pollOperation(opName);

  // If safety filter blocked the original prompt, retry once with a generic motion prompt.
  // The keyframe already has the visual content — we just need motion on it.
  const blockedFirst =
    !extractVideo(op) &&
    (op.response?.raiMediaFilteredCount ?? 0) > 0;
  if (blockedFirst) {
    console.log(
      `[veo] prompt blocked, retrying with safe fallback prompt for ${args.keyframePath}`,
    );
    opName = await startGeneration({
      imageBase64,
      imageMime,
      prompt: SAFE_FALLBACK_PROMPT,
      durationSeconds: args.durationSeconds,
    });
    op = await pollOperation(opName);
  }

  // Last resort: if Veo still won't generate (image content itself trips RAI),
  // render the static keyframe as a video so the pipeline doesn't fail.
  const blockedAgain =
    !extractVideo(op) &&
    (op.response?.raiMediaFilteredCount ?? 0) > 0;
  if (blockedAgain) {
    console.log(
      `[veo] still blocked after fallback — rendering static clip from keyframe for ${args.keyframePath}`,
    );
    await renderStaticClipFromImage({
      imagePath: args.keyframePath,
      durationSeconds: args.durationSeconds,
      outPath: args.outPath,
    });
    return args.outPath;
  }
  const video = extractVideo(op);
  if (!video) {
    console.error("[veo] unexpected response shape:", JSON.stringify(op.response, null, 2).slice(0, 1500));
    if (op.response?.raiMediaFilteredReasons?.length) {
      throw new Error(
        `Veo blocked by safety filter: ${op.response.raiMediaFilteredReasons.join("; ")}`,
      );
    }
    throw new Error("Veo returned no video — check terminal for response shape");
  }

  if (video.raiFilteredReason) {
    throw new Error(`Veo blocked by safety filter: ${video.raiFilteredReason}`);
  }

  if (video.bytesBase64Encoded) {
    await fs.writeFile(
      args.outPath,
      Buffer.from(video.bytesBase64Encoded, "base64"),
    );
  } else if (video.uri || video.gcsUri) {
    const uri = video.uri ?? video.gcsUri!;
    await downloadVideo(uri, args.outPath);
  } else {
    throw new Error("Veo response missing video data");
  }
  return args.outPath;
}

function extractVideo(op: VeoOpResponse): VideoBlob | null {
  const r = op.response;
  if (!r) return null;
  if (r.videos?.[0]) return r.videos[0];
  if (r.generateVideoResponse?.generatedSamples?.[0]?.video) {
    return r.generateVideoResponse.generatedSamples[0].video;
  }
  if (r.predictions?.[0]) {
    const p = r.predictions[0];
    return p.video ?? p;
  }
  return null;
}

async function renderStaticClipFromImage(args: {
  imagePath: string;
  durationSeconds: number;
  outPath: string;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    ffmpeg(args.imagePath)
      .inputOptions(["-loop 1", `-t ${args.durationSeconds}`])
      .videoFilters([
        `scale=${VIDEO_WIDTH}:${VIDEO_HEIGHT}:force_original_aspect_ratio=increase`,
        `crop=${VIDEO_WIDTH}:${VIDEO_HEIGHT}`,
        // Subtle slow zoom so the clip doesn't look frozen next to real Veo clips
        `zoompan=z='min(zoom+${STATIC_CLIP_ZOOM_RATE},${STATIC_CLIP_MAX_ZOOM})':d=${args.durationSeconds * VIDEO_FPS}:s=${VIDEO_WIDTH}x${VIDEO_HEIGHT}`,
        `fps=${VIDEO_FPS}`,
      ])
      .outputOptions([
        "-c:v libx264",
        "-preset veryfast",
        "-pix_fmt yuv420p",
        "-movflags +faststart",
      ])
      .output(args.outPath)
      .on("end", () => resolve())
      .on("error", (e) => reject(e))
      .run();
  });
}

async function downloadVideo(uri: string, outPath: string): Promise<void> {
  const token = await getAccessToken();
  const url = uri.startsWith("gs://")
    ? `https://storage.googleapis.com/${uri.slice(5)}`
    : uri;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Download failed: ${res.status}`);
  const ab = await res.arrayBuffer();
  await fs.writeFile(outPath, Buffer.from(ab));
}

export async function generateAllClips(args: {
  keyframePaths: string[];
  motions: string[];
  durations: number[];
  outDir: string;
  onProgress?: (i: number, total: number) => void;
}): Promise<string[]> {
  await fs.mkdir(args.outDir, { recursive: true });
  const results: string[] = [];
  for (let i = 0; i < args.keyframePaths.length; i++) {
    const out = path.join(args.outDir, `clip-${i + 1}.mp4`);
    await generateClip({
      keyframePath: args.keyframePaths[i],
      prompt: args.motions[i],
      durationSeconds: args.durations[i],
      outPath: out,
    });
    results.push(out);
    args.onProgress?.(i + 1, args.keyframePaths.length);
  }
  return results;
}
