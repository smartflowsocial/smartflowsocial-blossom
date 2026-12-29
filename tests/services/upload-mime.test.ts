import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { resolveUploadMime } from "../../src/services/upload-mime.js";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM1sAAAAASUVORK5CYII=",
  "base64"
);
const gif = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);

describe("resolveUploadMime", () => {
  let directory: string;
  let tempPath: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "blossom-upload-mime-"));
    tempPath = join(directory, "upload");
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("uses the detected MIME type and extension for valid uploads", async () => {
    await writeFile(tempPath, png);
    await expect(
      resolveUploadMime({
        tempPath,
        expectedMimeType: "image/png",
        headerContentType: "IMAGE/PNG; charset=binary",
      })
    ).resolves.toEqual({ mimeType: "image/png", extension: "png" });
  });

  it("sniffs files with a generic content type", async () => {
    await writeFile(tempPath, gif);
    await expect(
      resolveUploadMime({
        tempPath,
        headerContentType: "application/octet-stream",
      })
    ).resolves.toEqual({ mimeType: "image/gif", extension: "gif" });
  });

  it.each([
    { expectedMimeType: "image/jpeg", headerContentType: "image/png" },
    { expectedMimeType: "image/png", headerContentType: "video/mp4" },
  ])("rejects a conflicting token or header type", async (declarations) => {
    await writeFile(tempPath, png);
    await expect(
      resolveUploadMime({ tempPath, ...declarations })
    ).rejects.toMatchObject({ code: 400 });
  });

  it.each([
    '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    "<!doctype html><title>Non-media fixture</title>",
    "",
  ])(
    "rejects unsupported bytes despite a declared image type",
    async (body) => {
      await writeFile(tempPath, body);
      await expect(
        resolveUploadMime({ tempPath, headerContentType: "image/png" })
      ).rejects.toMatchObject({ code: 400, error: "invalid_request" });
    }
  );
});
