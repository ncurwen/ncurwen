# Dokploy

ncurwen.dev is self-hosted on a server managed by [Dokploy](https://dokploy.com). Kamal is not used.

## Verified (from the repo)

- The application builds from the repo's `Dockerfile`, on the `main` branch, and deploys automatically on push.
- Environment variables are managed in Dokploy, through its UI or CLI. The container's required variables are listed in [Docker image → Runtime contract](docker-image.md#runtime-contract).

## Deploy flow

Today, one push to `main` starts two independent things:

```mermaid
flowchart LR
  P[push to main] --> GA[GitHub Actions: CI]
  P --> D[Dokploy: build on server → replace container]
```

Nothing stands in front of a deploy: unlike AgilePanda, there is no pre-push hook running `bin/ci`. A commit that fails CI still ships.

Ways to gate deploys on CI:

| Option | How | Trade-off |
|---|---|---|
| A. CI triggers the deploy | Turn off Dokploy's auto-deploy, and add a final CI step that calls Dokploy's deploy webhook | Small change. The server still builds |
| B. CI builds the image | On a green run, build with `docker/build-push-action` (`cache-from: type=gha`), push to GHCR, and let Dokploy deploy that image | The server never builds (including the photo derivatives) and gets reliable layer caching. Costs Actions minutes |

## To confirm

- **`SOLID_QUEUE_IN_PUMA=true`** is set in the application's environment. Without it, contact form mail is queued but never sent (see [Runtime contract](docker-image.md#runtime-contract)).
- **Build cache**: whether the application's "clean cache" option is off, so layer caching survives between builds. This matters more here than in AgilePanda, because the derivatives layer re-encodes every photo when it can't be reused.
- **Server**: provider, size (CPU and RAM), architecture, OS, Dokploy version.
- **Volume**: how `/rails/storage` is mounted (named volume or bind mount), and where it lives on the host.
- **Domain**: the host, the container port (80), and whether Dokploy's HTTPS/Let's Encrypt is off (Cloudflare terminates TLS).
- **Zero-downtime**: whether rolling updates are on. If they are, the old and new containers share the SQLite volume for a moment, and the new one runs migrations while the old one is still serving.
- **Backups**: what, if anything, backs up the `/rails/storage` volume. The only data there is the cache, the job queue and contact form submissions, so losing it costs little.
- **Neighbours**: other services on the same Dokploy server (AgilePanda, MinIO, anything else).
