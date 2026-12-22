import console from "node:console";
import process from "node:process";
import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const { fetch, AbortSignal } = globalThis;

const repository = "smartflowsocial/smartflowsocial-blossom";
const appUuid = "r8cg00s0g48g84sg4ks84ww0";
const appPath = `/applications/${appUuid}`;
const origin = "https://blossom-api.smartflow.social";
const shaPattern = /^[a-f0-9]{40}$/;
const settled = new Set(["finished", "failed", "cancelled-by-user"]);

export function planDeployment(rows, target) {
  const active = rows.filter((row) => !settled.has(row.status));
  if (active.length > 1 || active.some((row) => row.commit !== target)) {
    throw new Error("Coolify already has another deployment in flight");
  }
  if (active.length === 1) return { action: "verify", row: active[0] };
  const last = rows.find((row) => row.status === "finished");
  if (last?.commit === target) return { action: "verify", row: last };
  if (!shaPattern.test(last?.commit) || !Number.isInteger(rows[0]?.id)) {
    throw new Error("Cannot establish a successful production baseline");
  }
  return { action: "deploy", previous: last.commit, latestId: rows[0].id };
}

async function requestCoolify(path, body) {
  const token = process.env.COOLIFY_RELEASE_TOKEN;
  if (!token)
    throw new Error("Missing the production Coolify deployment credential");
  return fetch(`https://coolify.smartflow.social/api/v1${path}`, {
    method: body ? "PATCH" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body && JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
}

async function coolify(path, body) {
  const response = await requestCoolify(path, body);
  if (!response.ok) {
    const challenge = response.headers.get("cf-mitigated") === "challenge";
    const json = response.headers
      .get("content-type")
      ?.includes("application/json");
    const source = challenge
      ? "Cloudflare challenge"
      : json
        ? "Coolify API"
        : "HTTP gateway";
    throw new Error(`${source} returned HTTP ${response.status} for ${path}`);
  }
  return response.json();
}

async function verifyCredentialScope() {
  // This existing, distinct app is also protected by Coolify after the edge.
  const response = await requestCoolify(
    "/applications/gks4ws0oc0ckswosowcs80cg"
  );
  await response.body?.cancel();
  if (
    ![403, 404].includes(response.status) ||
    !response.headers.get("content-type")?.includes("application/json") ||
    response.headers.get("cf-mitigated") === "challenge"
  ) {
    throw new Error(
      "Coolify did not confirm that an unrelated application is outside this credential's scope"
    );
  }
}

async function history() {
  const { deployments } = await coolify(`/deployments${appPath}?take=100`);
  if (!Array.isArray(deployments))
    throw new Error("Coolify deployment history unavailable");
  return deployments;
}

async function verifyLive(target) {
  const response = await fetch(`${origin}/ready?release=${Date.now()}`, {
    headers: { "Cache-Control": "no-store" },
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok || response.headers.get("x-source-commit") !== target)
    return false;
  const readiness = await response.json();
  return (
    readiness.status === "ready" &&
    readiness.checks?.db === true &&
    readiness.checks?.storage === true
  );
}

async function run() {
  const target = process.env.RELEASE_SHA;
  if (
    process.env.GITHUB_REPOSITORY !== repository ||
    process.env.GITHUB_REF !== "refs/heads/main" ||
    !shaPattern.test(target)
  )
    throw new Error("Expected an exact validated release on protected main");

  const app = await coolify(appPath);
  if (
    app.uuid !== appUuid ||
    app.git_repository !== repository ||
    app.git_branch !== "main" ||
    app.build_pack !== "dockerfile" ||
    app.settings?.is_auto_deploy_enabled !== false ||
    app.settings?.is_preview_deployments_enabled !== false ||
    !shaPattern.test(app.git_commit_sha)
  ) {
    throw new Error(
      "Coolify production is not pinned or its branch/build/trigger configuration differs"
    );
  }

  await verifyCredentialScope();
  const decision = planDeployment(await history(), target);
  if (decision.action === "deploy") {
    if (app.git_commit_sha !== decision.previous) {
      throw new Error(
        "Pin differs from the last successful deployment; reconcile the queue before retrying"
      );
    }
    const compare = JSON.parse(
      execFileSync("gh", [
        "api",
        `repos/${repository}/compare/${decision.previous}...${target}`,
      ])
    );
    if (compare.status !== "ahead")
      throw new Error(
        "Release would move production backward or across branches"
      );
    // Updating the pin and queuing the build is one Coolify operation.
    await coolify(appPath, { git_commit_sha: target, instant_deploy: true });
  }
  for (let attempt = 0; attempt < 110; attempt += 1) {
    const rows = await history();
    const row =
      decision.action === "deploy"
        ? rows.find((entry) => entry.id > decision.latestId)
        : rows.find((entry) => entry.id === decision.row.id);
    if (
      row &&
      (row.commit !== target ||
        ["failed", "cancelled-by-user"].includes(row.status))
    ) {
      throw new Error(
        "Coolify deployment failed or no longer targets the published commit"
      );
    }
    if (
      row?.status === "finished" &&
      (await verifyLive(target).catch(() => false))
    ) {
      await sleep(12000);
      if (await verifyLive(target)) {
        appendFileSync(
          process.env.GITHUB_STEP_SUMMARY,
          `Blossom ${process.env.RELEASE_TAG}, source \`${target}\`, Coolify deployment \`${row.deployment_uuid}\`. Readiness passed twice.\n`
        );
        return;
      }
    }
    await sleep(12000);
  }
  throw new Error(
    "Coolify did not confirm the finished revision and live readiness; reconcile before retrying"
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  run().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
