import crypto from "crypto";
import fs from "fs";
import path from "path";
import { pipeline } from "stream/promises";

import type { Request } from "express";

import { ApiError } from "../errors.js";

import type { UploadLane } from "./upload-context.js";

export const TEMP_DIR = "/tmp/sfs-blossom";

export async function cleanupAbandonedUploads(
  now = Date.now(),
  directory = TEMP_DIR
): Promise<void> {
  const cutoff = now - 24 * 60 * 60 * 1000;
  const entries = await fs.promises.readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !/^[0-9a-f-]{36}\.temp$/.test(entry.name)) continue;
    const filename = path.join(directory, entry.name);
    try {
      const file = await fs.promises.lstat(filename);
      if (file.isFile() && file.mtimeMs < cutoff)
        await fs.promises.unlink(filename);
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      )) {
        throw error;
      }
    }
  }
}

export interface StreamUploadResult {
  tempPath: string;
  sha256: string;
  bytesRead: number;
}

export async function uploadRequestStream(params: {
  req: Request;
  laneMaxBytes: number;
  laneExpectedSize?: number;
}): Promise<StreamUploadResult> {
  const { req, laneMaxBytes, laneExpectedSize } = params;
  const tempPath = path.join(TEMP_DIR, `${crypto.randomUUID()}.temp`);
  let bytesRead = 0;
  const hash = crypto.createHash("sha256");

  async function* checkedBody(): AsyncGenerator<Buffer> {
    for await (const chunk of req.iterator({
      destroyOnReturn: false,
    }) as AsyncIterable<Buffer>) {
      bytesRead += chunk.length;
      if (
        bytesRead > laneMaxBytes ||
        (laneExpectedSize !== undefined && bytesRead > laneExpectedSize)
      ) {
        throw new ApiError("Payload too large", 413, {
          error: "payload_too_large",
        });
      }
      hash.update(chunk);
      yield chunk;
    }
  }

  try {
    await pipeline(
      checkedBody(),
      fs.createWriteStream(tempPath, { flags: "wx", mode: 0o600 })
    );
    if (laneExpectedSize !== undefined && bytesRead !== laneExpectedSize) {
      throw new ApiError("Payload size does not match expected size", 400, {
        error: "invalid_request",
      });
    }
    return { tempPath, sha256: hash.digest("hex"), bytesRead };
  } catch (error) {
    await fs.promises.unlink(tempPath).catch(() => undefined);
    throw error;
  }
}

export function laneMaxBytesFor(
  lane: UploadLane,
  configuredCompatMaxBytes: number
): number {
  const maxUploadBytes = 250 * 1024 * 1024;
  if (lane === "compat") {
    return Math.min(maxUploadBytes, configuredCompatMaxBytes);
  }
  return maxUploadBytes;
}
