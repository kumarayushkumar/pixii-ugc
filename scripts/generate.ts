#!/usr/bin/env tsx
import { runPipeline } from "../lib/pipeline";
import path from "node:path";
import { randomUUID } from "node:crypto";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const image = arg("image");
  const name = arg("name") ?? "Product";
  const desc = arg("desc");

  if (!image) {
    console.error(
      "Usage: pnpm generate --image ./photo.jpg --name 'Magnesium Glycinate' --desc 'Sleep supplement'",
    );
    process.exit(1);
  }

  const id = randomUUID();
  const cwd = process.cwd();
  const outputDir = path.join(cwd, "public", "outputs");
  const workDir = path.join(cwd, "tmp", id);

  console.log(`\n▶ Job ${id}\n  Image: ${image}\n  Product: ${name}\n`);

  const result = await runPipeline({
    jobId: id,
    productImagePath: path.resolve(image),
    productName: name,
    productDescription: desc,
    outputDir,
    workDir,
    onProgress: (p) => console.log(`  [${(p.progress * 100).toFixed(0)}%] ${p.step}: ${p.message}`),
    onStoryboard: (s) => {
      console.log("\n  Storyboard:");
      s.shots.forEach((shot) =>
        console.log(`    Shot ${shot.index}: "${shot.voiceover}"`),
      );
      console.log();
    },
  });

  console.log(`\n✓ Done: ${result.videoPath}\n`);
}

main().catch((e) => {
  console.error("\n✗ Failed:", e);
  process.exit(1);
});
