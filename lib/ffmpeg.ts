import ffmpeg from "fluent-ffmpeg";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { CaptionWord } from "./clients/whisper";
import {
  VIDEO_AUDIO_BITRATE,
  VIDEO_FPS,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
} from "./constants";

const TARGET_W = VIDEO_WIDTH;
const TARGET_H = VIDEO_HEIGHT;

function run(cmd: ffmpeg.FfmpegCommand): Promise<void> {
  return new Promise((resolve, reject) => {
    cmd.on("end", () => resolve()).on("error", reject).run();
  });
}

export async function concatClipsAndAddVoice(args: {
  clipPaths: string[];
  audioPath: string;
  clipDurations: number[];
  captions: CaptionWord[];
  outPath: string;
  workDir: string;
}): Promise<string> {
  if (args.clipPaths.length !== args.clipDurations.length) {
    throw new Error("clipPaths and clipDurations must have equal length");
  }
  await fs.mkdir(args.workDir, { recursive: true });

  // 1) Normalize each clip to 1080x1920 / 30fps, no audio. Re-encoding here means
  //    the concat step can do a fast copy without resolution mismatches.
  const normalized: string[] = [];
  for (let i = 0; i < args.clipPaths.length; i++) {
    const out = path.join(args.workDir, `clip-${i + 1}.mp4`);
    await run(
      ffmpeg(args.clipPaths[i])
        .videoFilters([
          `scale=${TARGET_W}:${TARGET_H}:force_original_aspect_ratio=increase`,
          `crop=${TARGET_W}:${TARGET_H}`,
          `fps=${VIDEO_FPS}`,
        ])
        .outputOptions([
          "-an",
          "-c:v libx264",
          "-preset veryfast",
          "-pix_fmt yuv420p",
          "-t", String(args.clipDurations[i]),
          "-movflags +faststart",
        ])
        .output(out),
    );
    normalized.push(out);
  }

  // 2) Concat the silent clips into one continuous silent video.
  const concatList = path.join(args.workDir, "concat.txt");
  await fs.writeFile(
    concatList,
    normalized.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"),
  );
  const silentVideo = path.join(args.workDir, "silent.mp4");
  await run(
    ffmpeg()
      .input(concatList)
      .inputOptions(["-f concat", "-safe 0"])
      .outputOptions(["-c copy", "-movflags +faststart"])
      .output(silentVideo),
  );

  // 3) Mix the single voiceover over the concatenated silent video.
  //    apad pads with trailing silence if the voiceover is shorter than the video;
  //    -shortest stops at whichever input ends first (the video, since apad keeps audio going forever).
  const totalDuration = args.clipDurations.reduce((a, b) => a + b, 0);

  if (args.captions.length > 0) {
    const subtitlePath = path.join(args.workDir, "subs.ass");
    await fs.writeFile(subtitlePath, buildAss(args.captions));
    const escaped = subtitlePath.replace(/:/g, "\\:").replace(/\\/g, "\\\\");
    await run(
      ffmpeg()
        .input(silentVideo)
        .input(args.audioPath)
        .audioFilters([`apad=whole_dur=${totalDuration}`])
        .videoFilters([`subtitles='${escaped}'`])
        .outputOptions([
          "-map 0:v:0",
          "-map 1:a:0",
          "-c:v libx264",
          "-preset veryfast",
          "-pix_fmt yuv420p",
          "-c:a aac",
          `-b:a ${VIDEO_AUDIO_BITRATE}`,
          "-t", String(totalDuration),
          "-movflags +faststart",
        ])
        .output(args.outPath),
    );
  } else {
    await run(
      ffmpeg()
        .input(silentVideo)
        .input(args.audioPath)
        .audioFilters([`apad=whole_dur=${totalDuration}`])
        .outputOptions([
          "-map 0:v:0",
          "-map 1:a:0",
          "-c:v copy",
          "-c:a aac",
          `-b:a ${VIDEO_AUDIO_BITRATE}`,
          "-t", String(totalDuration),
          "-movflags +faststart",
        ])
        .output(args.outPath),
    );
  }

  return args.outPath;
}

function buildAss(words: CaptionWord[]): string {
  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${VIDEO_WIDTH}
PlayResY: ${VIDEO_HEIGHT}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default, Inter, 64, &H00FFFFFF, &H00000000, &H80000000, 1, 0, 0, 0, 100, 100, 0, 0, 1, 4, 2, 2, 60, 60, 220, 1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  // Group every 3 words into a caption chunk for readable pacing
  const chunks: { start: number; end: number; text: string }[] = [];
  for (let i = 0; i < words.length; i += 3) {
    const group = words.slice(i, i + 3);
    if (group.length === 0) continue;
    const text = group.map((w) => w.word.trim()).join(" ").toUpperCase();
    chunks.push({
      start: group[0].start,
      end: group[group.length - 1].end,
      text,
    });
  }

  const events = chunks
    .map(
      (c) =>
        `Dialogue: 0,${fmtTime(c.start)},${fmtTime(c.end)},Default,,0,0,0,,${escapeAss(
          c.text,
        )}`,
    )
    .join("\n");

  return header + events + "\n";
}

function fmtTime(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s - h * 3600 - m * 60;
  const intSec = Math.floor(sec);
  const cs = Math.round((sec - intSec) * 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(intSec).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeAss(text: string): string {
  return text.replace(/\n/g, "\\N").replace(/\{/g, "(").replace(/\}/g, ")");
}
