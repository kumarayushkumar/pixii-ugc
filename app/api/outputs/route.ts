import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";

export async function GET() {
  const dir = path.join(process.cwd(), "public", "outputs");
  try {
    const entries = await fs.readdir(dir);
    const files = await Promise.all(
      entries
        .filter((n) => n.endsWith(".mp4"))
        .map(async (name) => {
          const stat = await fs.stat(path.join(dir, name));
          return { name, size: stat.size, mtime: stat.mtimeMs };
        }),
    );
    files.sort((a, b) => b.mtime - a.mtime);
    return NextResponse.json({ files });
  } catch {
    return NextResponse.json({ files: [] });
  }
}
