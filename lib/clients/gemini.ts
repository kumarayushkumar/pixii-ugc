import { GoogleGenAI } from "@google/genai";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Shot, Storyboard } from "../types";
import { env } from "../env";
import {
  KEYFRAME_MODEL,
  KEYFRAME_RETRY_ATTEMPTS,
  KEYFRAME_RETRY_BASE_MS_OTHER,
  KEYFRAME_RETRY_BASE_MS_RATE_LIMITED,
} from "../constants";

interface ImagePart {
  data: string;
  mimeType: string;
}

function genAI(): GoogleGenAI {
  return new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
}

async function generateOne(
  prompt: string,
  refs: ImagePart[],
): Promise<Buffer> {
  const ai = genAI();
  const parts: Array<
    | { text: string }
    | { inlineData: { data: string; mimeType: string } }
  > = [{ text: prompt }];
  for (const ref of refs) {
    parts.push({ inlineData: { data: ref.data, mimeType: ref.mimeType } });
  }

  const resp = await ai.models.generateContent({
    model: KEYFRAME_MODEL,
    contents: [{ role: "user", parts }],
  });

  const candidates = resp.candidates ?? [];
  for (const cand of candidates) {
    for (const p of cand.content?.parts ?? []) {
      if (p.inlineData?.data) {
        return Buffer.from(p.inlineData.data, "base64");
      }
    }
  }
  throw new Error("Gemini returned no image");
}

export async function generateKeyframes(args: {
  storyboard: Storyboard;
  productImage: ImagePart;
  outDir: string;
  onProgress?: (i: number, total: number) => void;
}): Promise<string[]> {
  await fs.mkdir(args.outDir, { recursive: true });
  const paths: string[] = [];
  let personaRef: ImagePart | null = null;

  for (const shot of args.storyboard.shots) {
    const refs: ImagePart[] = [args.productImage];
    if (personaRef) refs.push(personaRef);

    const prompt = buildPrompt(shot, args.storyboard, !!personaRef);
    const buf = await retry(() => generateOne(prompt, refs), KEYFRAME_RETRY_ATTEMPTS);
    const out = path.join(args.outDir, `keyframe-${shot.index}.png`);
    await fs.writeFile(out, buf);
    paths.push(out);

    // After shot 1, lock the persona look by reusing this keyframe as a reference
    if (shot.index === 1) {
      personaRef = { data: buf.toString("base64"), mimeType: "image/png" };
    }
    args.onProgress?.(shot.index, args.storyboard.shots.length);
  }
  return paths;
}

function buildPrompt(shot: Shot, sb: Storyboard, hasPersona: boolean): string {
  const personaLine = hasPersona
    ? "Use the SAME PERSON shown in the second reference image. Keep their face, hair, body, and clothing identical."
    : `Persona: ${sb.persona}`;

  return [
    `Vertical 9:16 photo, 1080x1920, smartphone-shot UGC look, natural lighting.`,
    `${personaLine}`,
    `Use the product from the first reference image EXACTLY. Same shape, colors, label, branding. Do not invent details.`,
    `Scene: ${shot.visual}`,
    `CRITICAL: subject's mouth is FULLY CLOSED or in a soft closed-lip smile. NOT open. NOT mid-speech. NOT showing teeth in a talking pose. Lips together. This is a still pose, not a moment of speaking.`,
    `Photorealistic, no text overlays, no logos other than the product's own.`,
  ].join(" ");
}

async function retry<T>(fn: () => Promise<T>, n: number): Promise<T> {
  let last: unknown;
  for (let i = 0; i < n; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      const msg = e instanceof Error ? e.message : String(e);
      const wait =
        /(503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded)/i.test(msg)
          ? KEYFRAME_RETRY_BASE_MS_RATE_LIMITED * (i + 1)
          : KEYFRAME_RETRY_BASE_MS_OTHER * (i + 1);
      console.log(`[keyframes] ${msg.slice(0, 100)} — retry ${i + 1}/${n} in ${wait / 1000}s`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw last;
}

export async function imageFileToPart(filePath: string): Promise<ImagePart> {
  const buf = await fs.readFile(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mimeType =
    ext === ".png"
      ? "image/png"
      : ext === ".webp"
        ? "image/webp"
        : "image/jpeg";
  return { data: buf.toString("base64"), mimeType };
}
