# Cats-pajamas production release: Play2Go

This runbook is a candidate, not an activated deployment. Production is currently
served from the Nginx document root at `/srv/cats-pajamas/stage` and the app
from the Compose project at `/srv/cats-pajamas/backend-stage`. Retain the
verified live Compose override, env files, DB and media. The old release scripts
and its backup jobs do not apply to the new box. Never reuse their SSH identity.

## Prepare only

1. Check out the reviewed commit in a clean tree without any production env file,
   runtime media or guest data. Use Node 22, `npm ci`, and run `npm run check`.
   The manual GitHub workflow requires a successful Check for the exact main SHA;
   it only packages a candidate and has no credentials or VPS access.
2. Download the exact run artifact and verify `sha256sum -c SHA256SUMS`. Inspect
   the two archive listings and confirm `COMMIT`. Back up and compare the
   actual public media inventory with the candidate. Maintain any intentionally
   public, operator-managed media separately from built static assets. Do not
   copy original private media, prod configs, or guest data into the build.
   Backend artifact is source, not Docker image or a database migration bundle.
3. Rehearse in an isolated staging project (different loopback ports and data)
   with a synthetic DB fixture. Disable Telegram, staff notifications, and jobs
   there, and compare the expected schema version with production using metadata
   only. Run the full booking flow in staging; don't place real reservations.

## Before first promotion (manual)

- Create and restore-test a private off-host backup; keep deployment independent
  from restore. Snapshot current Nginx config, app image ID, Compose input
  topology, and live frontend tree. Verify checksums and keep rollback material
  independent of the staging directory. Record the exact Nginx locations for
  API, media, TLS, www redirect, ACME, SPA routes and true 404s.
- Provision an unprivileged deploy user with access only to a staging inbox and
  a fixed, reviewed promotion helper. Pin host identity independently; do not
  grant the user membership in `docker` or arbitrary sudo. First rollout needs
  separate explicit promotion with root coordination until server side is set.
- Put each validated release in an immutable versioned directory, then move Nginx's
  frontend document root to a symlink on the same filesystem by a separately
  reviewed one-time configuration change. Preserve old assets for cached pages.
  Keep private env, DB, Nginx and runtime media outside the release.
- Build and tag app images by full commit SHA, with the reviewed live build
  recipe and the same pinned runtime/runtime env. Test the image in isolation;
  set the production override to the exact tag. Stop the old app before
  starting production Telegram polling; never run two live polling instances.
  Promote the app only, leaving PostgreSQL and PostgREST intact. Keep the previous
  tag available; do not remove volumes, restore databases, or apply migrations
  from the release path.
- Promote frontend by atomically replacing its version symlink; use a process
  lock for the complete app/frontend promotion. Keep prior image tag and symlink
  until tests succeed. Verify both local and external `/`, `/menu/`,
  `/booking`, `/api/events`, protected admin responses, a real 404, static
  assets, and www redirect. Verify Telegram polling without creating actual
  reservations or sending staff messages for a release check.
- On failure restore the previous frontend pointer and app image tag, restart
  only the app, and repeat health checks. A future schema change needs a separate
  backed-up, rehearsed and reversible migration. Rolling back code must not
  roll back or overwrite live guest records.

No server promotion helper is installed by this commit. Treat any old scripts
and deploy keys as retired until explicitly rotated, not as fallback tools.
