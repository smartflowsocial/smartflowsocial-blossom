import { finalizeEvent, generateSecretKey } from "nostr-tools";
import { describe, expect, it } from "vitest";

import { ApiError } from "../../src/errors.js";
import { parseBlossomAuthorizationHeader } from "../../src/services/auth.js";

describe("security auth hardening", () => {
  it("honors the server scope of a cryptographically valid proof", () => {
    const key = generateSecretKey();
    const now = Math.floor(Date.now() / 1000);
    const auth = (host: string) => {
      const event = finalizeEvent(
        {
          kind: 24242,
          created_at: now,
          content: "Delete a fixture blob",
          tags: [
            ["t", "delete"],
            ["expiration", String(now + 60)],
            ["server", host],
          ],
        },
        key
      );
      return (
        "Nostr " + Buffer.from(JSON.stringify(event)).toString("base64url")
      );
    };
    expect(() =>
      parseBlossomAuthorizationHeader(auth("otro.example.test"))
    ).toThrow(ApiError);
    expect(
      parseBlossomAuthorizationHeader(auth("blossom.smartflow.social")).verb
    ).toBe("delete");
  });
  it("rejects invalid auth scheme", () => {
    expect(() => parseBlossomAuthorizationHeader("Basic abc")).toThrow(
      ApiError
    );
  });

  it("rejects malformed header payload", () => {
    expect(() => parseBlossomAuthorizationHeader("Bearer bad-base64")).toThrow(
      Error
    );
  });
});
