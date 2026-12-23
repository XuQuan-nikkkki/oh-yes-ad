import { IMAGE_ID } from "./image-upload-config";

export type ImageAttachmentInput = { url: string; name: string | null };

export function parseImageAttachments(value: unknown): ImageAttachmentInput[] | null {
  if (!Array.isArray(value) || value.length > 20) return null;
  const images: ImageAttachmentInput[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const image = item as Record<string, unknown>;
    if (typeof image.url !== "string" || !image.url.startsWith("/api/images/") ||
      !IMAGE_ID.test(image.url.slice("/api/images/".length)) ||
      (image.name != null && typeof image.name !== "string")) return null;
    images.push({ url: image.url, name: typeof image.name === "string" ? image.name.trim().slice(0, 255) || null : null });
  }
  return images;
}
