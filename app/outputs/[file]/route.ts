import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ file: string }> },
) {
  const { file } = await params;
  if (!/^[a-f0-9-]{36}\.mp4$/i.test(file)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  const fp = path.join(process.cwd(), "public", "outputs", file);
  try {
    const data = await fs.readFile(fp);
    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(data.length),
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
}
