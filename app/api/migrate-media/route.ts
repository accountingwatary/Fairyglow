import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { storeFile } from "@/lib/catalog";
import { getDb } from "@/lib/db";
import { classifyFile, isBlobUrl, MAX_STORED_BYTES } from "@/lib/media";

export const maxDuration = 300;

const BATCH = 8;

async function shrink(bytes: Buffer) {
  const sharp = (await import("sharp")).default;
  for (const [side, quality] of [
    [2000, 82],
    [1600, 75],
    [1200, 70],
  ]) {
    const out = await sharp(bytes)
      .rotate()
      .resize(side, side, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
    if (out.length <= MAX_STORED_BYTES) return out;
  }
  return null;
}

export async function POST(request: Request) {
  const token = process.env.MIGRATE_TOKEN;
  if (!token || request.headers.get("x-migrate-token") !== token) {
    return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  }
  const afterId = Number(new URL(request.url).searchParams.get("after") ?? 0);
  const db = await getDb();
  const rows = await db.query<{ id: number; kind: string; url: string }>(
    "SELECT id, kind, url FROM media WHERE id > ? ORDER BY id ASC",
    [afterId],
  );
  const pending = rows.filter((row) => isBlobUrl(String(row.url)));
  const batch = pending.slice(0, BATCH);
  const moved: number[] = [];
  const skipped: { id: number; reason: string }[] = [];

  for (const row of batch) {
    const url = String(row.url);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`download ${response.status}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      const classified = classifyFile("", new URL(url).pathname);
      if (!classified) throw new Error("unknown type");
      let stored: string;
      if (classified.kind === "image" && classified.ext !== "gif") {
        const small = await shrink(bytes);
        if (!small) throw new Error("image too large");
        stored = await storeFile(small, "jpg");
      } else {
        if (bytes.length > MAX_STORED_BYTES) throw new Error(`${classified.kind} is ${bytes.length} bytes`);
        stored = await storeFile(bytes, classified.ext);
      }
      await db.query("UPDATE media SET url = ? WHERE id = ?", [stored, Number(row.id)]);
      moved.push(Number(row.id));
    } catch (error) {
      skipped.push({ id: Number(row.id), reason: error instanceof Error ? error.message : "failed" });
    }
  }

  const lastId = batch.length > 0 ? Number(batch[batch.length - 1].id) : afterId;
  const remaining = pending.length - batch.length;
  if (remaining === 0) {
    revalidatePath("/", "layout");
  }
  return NextResponse.json({ moved, skipped, lastId, remaining });
}
