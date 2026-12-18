"use client";

import { useEffect, useRef, useState } from "react";

type Item = {
  key: string;
  name: string;
  kind: "image" | "video";
  preview: string;
  status: "uploading" | "done" | "error";
  error?: string;
  url?: string;
};

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime";
const LIMIT = 8;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_SIDE = 2000;

async function shrink(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    for (const quality of [0.85, 0.75, 0.6]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= MAX_BYTES) {
        if (scale === 1 && file.size <= blob.size) return file;
        return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
      }
    }
  } catch {
    return file;
  }
  return file;
}

async function send(file: File) {
  const ready = await shrink(file);
  if (ready.size > MAX_BYTES) throw new Error("Larger than 4MB");
  const body = new FormData();
  body.append("file", ready);
  const response = await fetch("/api/media", { method: "POST", body });
  const result = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!response.ok || !result.url) throw new Error(result.error || "Upload failed");
  return result.url;
}

export function MediaPicker() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    return () => itemsRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
  }, []);

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;
    const onSubmit = (event: Event) => {
      if (itemsRef.current.some((item) => item.status === "uploading")) {
        event.preventDefault();
        event.stopPropagation();
        window.alert("Wait for the uploads to finish.");
      }
    };
    const onReset = () => {
      itemsRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
      setItems([]);
    };
    form.addEventListener("submit", onSubmit);
    form.addEventListener("reset", onReset);
    return () => {
      form.removeEventListener("submit", onSubmit);
      form.removeEventListener("reset", onReset);
    };
  }, []);

  function update(key: string, patch: Partial<Item>) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function remove(key: string) {
    setItems((current) => {
      const item = current.find((entry) => entry.key === key);
      if (item) URL.revokeObjectURL(item.preview);
      return current.filter((entry) => entry.key !== key);
    });
  }

  async function take(files: File[]) {
    const room = Math.max(0, LIMIT - itemsRef.current.length);
    const picked = files.slice(0, room).map((file, index) => ({
      file,
      item: {
        key: `${Date.now()}-${index}-${file.name}`,
        name: file.name,
        kind: file.type.startsWith("video/") ? "video" : "image",
        preview: URL.createObjectURL(file),
        status: "uploading",
      } satisfies Item,
    }));
    setItems((current) => [...current, ...picked.map((entry) => entry.item)]);
    if (inputRef.current) inputRef.current.value = "";
    for (const { file, item } of picked) {
      try {
        update(item.key, { status: "done", url: await send(file) });
      } catch (error) {
        update(item.key, { status: "error", error: error instanceof Error ? error.message : "Upload failed" });
      }
    }
  }

  function onDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setOver(false);
    void take(Array.from(event.dataTransfer.files));
  }

  return (
    <div>
      <div
        className={over ? "drop over" : "drop"}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          onChange={(event) => void take(Array.from(event.target.files ?? []))}
        />
        <span>Drop photos or videos here, or tap to choose</span>
      </div>
      {items.length > 0 ? (
        <ul className="picks">
          {items.map((item) => (
            <li key={item.key}>
              {item.kind === "video" ? <video src={item.preview} muted playsInline /> : <img src={item.preview} alt="" />}
              <span>
                {item.status === "uploading"
                  ? "Uploading…"
                  : item.status === "error"
                    ? `${item.error ?? "Failed"}, remove and retry`
                    : item.name}
              </span>
              {item.status !== "uploading" ? (
                <button type="button" className="text-btn" onClick={() => remove(item.key)}>
                  Remove
                </button>
              ) : null}
              {item.url ? <input type="hidden" name="mediaUrl" value={item.url} /> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
