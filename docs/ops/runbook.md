# Operations Runbook

## Primary Signals

- `/ready` dependency checks.
- `gateway_http_requests_total` for request status distribution.
- `gateway_http_request_duration_ms` histogram for latency trend.
- `gateway_pending_commits` gauge for reconciliation pressure.

## Incident Triage

1. Verify `/ready` payload and identify failing dependency check.
2. Inspect recent logs for `upload_failed`, `Commit flush failed`, and policy/commit upstream
   warnings.
3. Confirm SmartFlow internal endpoint reachability and shared secret alignment.
4. If metrics endpoint is unavailable, inspect service process logs and restart behavior.

## Mitigation Actions

- High backlog: scale instance count and confirm commit endpoint health.
- Policy unavailable: preserve fail-closed compat lane and communicate degraded compatibility flow.
- Elevated 5xx rate: identify most frequent route and error code labels, then roll back recent
  deployment if needed.

## Hosted releases

Open PRs against `main`. Keep the existing Coolify staging application's automatic deployment from
`main`. Qualify protocol, storage and policy readiness there or with isolated fixtures. Create the
matching version tag on the exact qualified SHA. Wait for the image build and Release Security scan,
then publish the immutable GitHub release. Numbered `-rc.N` prereleases are eligible when explicitly
chosen for production.

The `release-deploy.yml` workflow uses the protected `production` environment. If automation
published with `GITHUB_TOKEN`, dispatch the workflow on `main` with the numeric `release_id`. The
workflow requires a pinned Coolify production application with webhook and preview deployment
disabled. It records the deployment ID and checks that `/ready` serves the released commit.

When provisioning or rotating `COOLIFY_RELEASE_TOKEN`, scope it to the Blossom production app with
read, write and deploy permissions. Before installing it, use the Coolify API from a trusted
operator session to confirm that the token can read the Blossom app and its deployment history, and
that Coolify itself denies a read of a known unrelated app. A Cloudflare challenge does not
establish credential scope. Routine releases verify the configured Blossom app, deployment history
and exact live revision. Keep production webhook and previews disabled and the staging webhook
enabled.

For emergency recovery, suspend release dispatches and restore the previously qualified retained
image in Coolify. Verify readiness, pending commits and the application identity. Keep the storage,
database and volumes in place. If Coolify accepted a deployment request but the workflow lost its
receipt, check Coolify history and the current pin before retrying. Keep the previous successful
image through qualification of its replacement.
