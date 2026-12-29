import mime from "mime";

// Keep aligned with SmartFlowSocial's canonical upload policy.
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
  "video/mp4",
  "video/webm",
  "video/ogg",
  "video/quicktime",
]);

export function isAllowedMime(mimeType: string): boolean {
  return ALLOWED_MIME_TYPES.has(mimeType.toLowerCase());
}

export function getExtension(mimeType: string): string | null {
  const ext = mime.getExtension(mimeType);
  if (ext === "jpeg") return "jpg";
  return ext;
}

export function getType(pathOrExt: string): string | null {
  return mime.getType(pathOrExt);
}
