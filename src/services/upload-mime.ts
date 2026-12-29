import { fileTypeFromFile } from "file-type";

import { ApiError } from "../errors.js";
import { getExtension, isAllowedMime } from "../utils/mime.js";

function declaredMime(value?: string): string | undefined {
  const mime = value?.split(";")[0]?.trim().toLowerCase();
  if (mime === "image/jpg") return "image/jpeg";
  if (mime === "application/octet-stream") return undefined;
  return mime || undefined;
}

export async function resolveUploadMime(params: {
  tempPath: string;
  expectedMimeType?: string;
  headerContentType?: string;
}): Promise<{ mimeType: string; extension: string | null }> {
  const { tempPath, expectedMimeType, headerContentType } = params;
  const fileInfo = await fileTypeFromFile(tempPath).catch(() => undefined);
  const mimeType = fileInfo?.mime;
  if (!mimeType || !isAllowedMime(mimeType)) {
    throw new ApiError("Unsupported image or video file", 400, {
      error: "invalid_request",
    });
  }

  for (const declared of [expectedMimeType, headerContentType]) {
    const mime = declaredMime(declared);
    if (mime && mime !== mimeType) {
      throw new ApiError(
        "File content does not match declared media type",
        400,
        {
          error: "invalid_request",
        }
      );
    }
  }

  return { mimeType, extension: getExtension(mimeType) ?? fileInfo.ext };
}
