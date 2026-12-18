import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { storeFile } from "@/lib/catalog";
import { classifyFile, MAX_STORED_BYTES } from "@/lib/media";

export async function POST(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Sign in to upload." }, { status: 401 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Choose a file." }, { status: 400 });
  }
  if (file.size > MAX_STORED_BYTES) {
    return NextResponse.json({ error: "File is larger than 4MB." }, { status: 413 });
  }
  const classified = classifyFile(file.type, file.name);
  if (!classified) return NextResponse.json({ error: "Use a photo or video file." }, { status: 400 });
  const url = await storeFile(Buffer.from(await file.arrayBuffer()), classified.ext);
  return NextResponse.json({ url });
}
