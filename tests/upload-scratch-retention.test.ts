import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { expect, it } from "vitest";

import { cleanupAbandonedUploads } from "../src/services/upload-stream.js";

it("removes abandoned scratch without discarding recent uploads or unrelated files", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "blossom-retention-test-")
  );
  const stale = "fe358de9-0084-4f69-bea4-e51df96b9f30.temp";
  const recent = "a5052633-da7b-4caf-ac7c-9f8c15010ab3.temp";
  const unrelated = "keep.txt";
  try {
    await Promise.all(
      [stale, recent, unrelated].map((name) =>
        fs.writeFile(path.join(directory, name), "synthetic fixture")
      )
    );
    const older = new Date(Date.now() - 48 * 60 * 60 * 1000);
    await fs.utimes(path.join(directory, stale), older, older);
    await fs.utimes(path.join(directory, unrelated), older, older);
    await cleanupAbandonedUploads(Date.now(), directory);
    expect((await fs.readdir(directory)).sort()).toEqual([recent, unrelated]);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
