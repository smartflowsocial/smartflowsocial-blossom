import { beforeEach, describe, expect, it, vi } from "vitest";

import deleteRoute from "../../src/routes/delete.js";
import type { AppRequest } from "../../src/types.js";

const HASH = "a".repeat(64);
const KEY = `${HASH}.jpg`;
const deleteBlobMock = vi.fn();
const deleteObjectMock = vi.fn();
vi.mock("../../src/services/storage.js", () => ({
  deleteObject: (key: string) => deleteObjectMock(key),
}));

function mockRes() {
  return {
    statusCode: 0,
    end: vi.fn(),
    status(code: number) {
      this.statusCode = code;
      return this;
    },
  };
}

function createReq(
  overrides: Partial<{
    params: { key?: string };
    blossom: { verb: string; auth: { pubkey: string; tags: string[][] } };
    app: { db: { deleteBlob: (key: string, pubkey: string) => boolean } };
  }> = {}
): AppRequest {
  return {
    params: { key: KEY },
    blossom: {
      verb: "delete",
      auth: { pubkey: "pk", tags: [["x", HASH]] },
    },
    app: { db: { deleteBlob: deleteBlobMock } },
    ...overrides,
  } as unknown as AppRequest;
}

describe("DELETE /:key", () => {
  beforeEach(() => {
    deleteBlobMock.mockReset();
    deleteObjectMock.mockReset();
  });

  it("returns 401 when verb is not delete", async () => {
    const req = createReq({
      blossom: { verb: "upload", auth: { pubkey: "p", tags: [] } },
    });
    const res = mockRes();
    await expect(deleteRoute(req, res as never)).rejects.toMatchObject({
      message: "Expected t tag value 'delete'",
      code: 401,
    });
  });

  it("returns 400 when key is missing", async () => {
    const req = createReq({ params: {} });
    const res = mockRes();
    await expect(deleteRoute(req, res as never)).rejects.toMatchObject({
      message: "Missing key",
      code: 400,
    });
    expect(deleteBlobMock).not.toHaveBeenCalled();
  });

  it("returns 401 when x tag is missing", async () => {
    const req = createReq({
      blossom: { verb: "delete", auth: { pubkey: "p", tags: [] } },
    });
    const res = mockRes();
    await expect(deleteRoute(req, res as never)).rejects.toMatchObject({
      message: "Missing or mismatched x tag",
      code: 401,
    });
  });

  it("refuses a different blob hash before touching database or storage", async () => {
    const req = createReq({
      blossom: {
        verb: "delete",
        auth: { pubkey: "pk", tags: [["x", "b".repeat(64)]] },
      },
    });
    await expect(deleteRoute(req, mockRes() as never)).rejects.toMatchObject({
      code: 401,
    });
    expect(deleteBlobMock).not.toHaveBeenCalled();
    expect(deleteObjectMock).not.toHaveBeenCalled();
  });

  it("keeps a shared URL intact even with the owner's valid delete proof", async () => {
    const req = createReq();
    await expect(deleteRoute(req, mockRes() as never)).rejects.toMatchObject({
      code: 409,
    });
    expect(deleteBlobMock).not.toHaveBeenCalled();
    expect(deleteObjectMock).not.toHaveBeenCalled();
  });
});
