import { readStoredFile } from "@/lib/catalog";
import { parseStoredUrl } from "@/lib/media";

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const stored = parseStoredUrl(`/media/${file}`);
  const found = stored ? await readStoredFile(stored.id) : null;
  if (!found) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(found.bytes), {
    headers: {
      "Content-Type": found.mime,
      "Content-Length": String(found.bytes.length),
      "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
