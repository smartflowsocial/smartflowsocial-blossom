import express from "express";

import { loadConfig } from "../config.js";
import { fetchJsonWithRetry } from "../services/http-client.js";
import { compatPolicyFetchOptions } from "../services/policy.js";
import { probeStorage, type StorageProbeResult } from "../services/storage.js";
import type { AppInstance } from "../types.js";

const READINESS_TIMEOUT_MS = 8_000;

export function createHealthRouter(
  app: express.Application & AppInstance,
  options?: {
    probeStorage?: () => Promise<StorageProbeResult>;
    readinessTimeoutMs?: number;
  }
): express.Router {
  const router = express.Router();
  const sourceCommit = process.env["SOURCE_COMMIT"];
  router.use(["/health", "/ready"], (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (sourceCommit && /^[a-f0-9]{40}$/.test(sourceCommit)) {
      res.set("X-Source-Commit", sourceCommit);
    }
    next();
  });
  router.get("/health", (_req, res) => {
    res.status(200).send("OK");
  });

  router.get("/ready", async (_req, res) => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve();
      }, options?.readinessTimeoutMs ?? READINESS_TIMEOUT_MS);
    });

    try {
      const config = loadConfig();
      const db = app.db.ping();
      const pendingCommits = app.db.countRetryableUncommitted();
      const deadLetterCommits = app.db.countDeadLetterUncommitted();
      const policyConfigured = Boolean(
        config.sfs.policyUrl && config.sfs.internalSecret
      );
      const results: { storage?: StorageProbeResult; policy?: boolean } = {};

      const storageCheck = (async () => {
        results.storage = await (options?.probeStorage ?? probeStorage)();
      })();
      const policyCheck = (async () => {
        if (!policyConfigured) return;
        const result = await fetchJsonWithRetry<unknown>(
          `${config.sfs.policyUrl.replace(/\/$/, "")}?pubkey=readiness_probe`,
          "GET",
          {
            ...compatPolicyFetchOptions,
            signal: controller.signal,
            headers: { "x-internal-secret": config.sfs.internalSecret },
          }
        );
        if (!controller.signal.aborted) results.policy = result.ok;
      })();
      await Promise.race([Promise.all([storageCheck, policyCheck]), deadline]);

      const storageResult: StorageProbeResult = results.storage ?? {
        ok: false,
        reason: "timeout",
      };
      const policyTimedOut = policyConfigured && results.policy === undefined;
      const policy = policyConfigured
        ? results.policy === true
          ? "ok"
          : "unavailable"
        : "not_configured";
      const checks = {
        db,
        storage: storageResult.ok,
        pendingCommits,
        deadLetterCommits,
        policy,
        ...(storageResult.ok
          ? { storageProbe: storageResult.probe }
          : { storageError: storageResult.reason }),
        ...(policyTimedOut ? { policyError: "timeout" } : {}),
      };
      const failedChecks: string[] = [];
      if (!db) failedChecks.push("db");
      if (!storageResult.ok) failedChecks.push("storage");
      if (checks.policy === "unavailable") failedChecks.push("policy");
      if (pendingCommits > config.sfs.readinessMaxPendingCommits) {
        failedChecks.push("pending_commits");
      }
      if (deadLetterCommits > config.sfs.readinessMaxDeadLetterCommits) {
        failedChecks.push("dead_letter_commits");
      }

      if (failedChecks.length === 0) {
        res.status(200).json({ status: "ready", checks });
        return;
      }
      res.status(503).json({ status: "not_ready", checks, failedChecks });
    } catch {
      if (res.headersSent) return;
      res.status(503).json({
        status: "not_ready",
        checks: { error: "readiness_check_failed" },
        failedChecks: ["readiness"],
      });
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  });
  return router;
}
