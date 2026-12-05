# Docker image

Source: [`Dockerfile`](../../Dockerfile). Dokploy builds it on the production server for every push to `main`. It is a production-only image; development runs natively with `bin/dev`.

## Stages

| Stage | From | Does |
|---|---|---|
| `base` | `ruby:4.0.5-slim` | Runtime packages (`curl`, `libjemalloc2`, `libvips`, `sqlite3`); sets `RAILS_ENV=production`, a deployment bundle without the development group, and jemalloc via `LD_PRELOAD` |
| `build` | `base` | Compilers, Node through `node-build`, `bundle install` and bootsnap, `npm ci`, the [garden photo derivatives](#garden-photo-derivatives), `assets:precompile` (runs esbuild and the Tailwind CLI through jsbundling/cssbundling), then deletes `node_modules` |
| final | `base` | Copies the bundle and `/rails` from `build`, then runs as uid 1000 (`rails`), which owns all of `/rails` |

Node and the build toolchain never reach the final image.

## Garden photo derivatives

The originals in `app/assets/images/garden` are ~1.1 MB each. `lib/garden_derivatives.rb` (libvips, through `ruby-vips`) writes three WebP copies of each into `app/assets/images/garden-derivatives`:

| Variant | Size | Quality | Used for |
|---|---|---|---|
| `240.webp` / `480.webp` | 240 / 480 px wide | 72 | Grid tiles (`srcset`) |
| `large.webp` | the source's own resolution | 80 | Hero and the full-screen viewer |

It also writes `.dimensions.json` with each photo's width and height, which the gallery uses for `width`/`height` attributes. Propshaft skips dotfiles, so it is never published.

The derivatives are **generated, never committed** (`.gitignore` and `.dockerignore` both exclude them):

- **In the image**: `script/generate_derivatives` runs on its own layer, after `npm ci` and before `COPY . .`. That layer's inputs are only the script, `lib/garden_derivatives.rb` and the originals, so a code-only deploy reuses it. Changing a photo or the encoder settings re-runs it (~1 minute of CPU for 94 photos on an M-series Mac; likely longer on the server). It must come before `assets:precompile`, so Propshaft fingerprints the output.
- **In development**: `bin/rails garden:derivatives` (add `FORCE=1` to rebuild everything). Without them, `/garden` still works by falling back to the originals.
- **Invalidation**: the generator rebuilds a photo when any of its outputs is missing or older than the source. It stamps a hash of `VARIANTS` into `.dimensions.json`, so changing a size or quality rebuilds the whole set.

## Runtime contract

What the container expects from Dokploy:

| Need | Value | Why |
|---|---|---|
| Port | `80` | Thruster listens on 80 and proxies to Puma on 3000 |
| Volume | `/rails/storage` | Holds all four SQLite databases. Without it, every deploy starts with an empty database |
| `RAILS_MASTER_KEY` | contents of `config/master.key` | Decrypts credentials (SMTP, Turnstile, Rollbar) |
| `SOLID_QUEUE_IN_PUMA` | `true` | Runs the Solid Queue supervisor inside Puma (`config/puma.rb`). **Without it, nothing processes jobs, and contact form mail (`deliver_later`) is queued but never sent.** Kamal's `config/deploy.yml` set it; see [Dokploy → To confirm](dokploy.md#to-confirm) |
| `RAILS_MAX_THREADS` | optional, default 3 | Puma threads |
| `RAILS_LOG_LEVEL` | optional, default `info` | |

**Boot** (`bin/docker-entrypoint`): runs `db:prepare` when the command is `./bin/rails server` (this creates or migrates all four databases), then `exec`s the command. Migrations therefore run each time a new container starts, before it serves traffic.

**Health**: `/up` returns 200 once the app has booted, and `silence_healthcheck_path` keeps it out of the logs. The image has no `HEALTHCHECK` (see the backlog).

## Verified (local build, 2026-12-04)

- `docker build .` succeeds on this branch.
- The image contains 282 WebP derivatives (94 photos × 3) and no JPEG copies.
- `.dimensions.json` carries the current settings stamp, and `public/assets` doesn't include it.
- Run with `SECRET_KEY_BASE_DUMMY=1`:
  - `/up`, `/garden` and `/garden/<photo>` return 200, and `/garden/nope` returns 404.
  - Assets come back with `cache-control: public, max-age=31556952, immutable`.
- The image is 831 MB.

## Backlog

1. **No `HEALTHCHECK`.** AgilePanda's image curls `http://localhost/up` every 30s; Dokploy and Docker can then tell a booted container from a crashed one. `curl` is already installed.
2. **The photos are in the image four times** (~310 MB of the 831 MB):
   - the originals in `app/assets/images/garden` and again in `public/assets/garden`;
   - the derivatives in `app/assets/images/garden-derivatives` and again in `public/assets/garden-derivatives`.

   Production only serves the derivatives. Excluding the originals from Propshaft would need the fallback in `PhotoGalleryComponent` to change.
3. **Stale Kamal references**:
   - `config/deploy.yml`;
   - the `/config/deploy*.yml` and `/.kamal` lines in `.dockerignore`;
   - "Use with Kamal" in the `Dockerfile` header.
4. **Versions are duplicated.** Ruby is in both `.ruby-version` and `ARG RUBY_VERSION`, so the two have to be bumped together.
5. **Builds run on the production server.** They compete with the live app for CPU and RAM, and they aren't gated by CI. Options are under [Deploy flow](dokploy.md#deploy-flow).
