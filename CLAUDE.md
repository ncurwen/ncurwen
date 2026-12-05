# CLAUDE.md

## Stack

- Rails 8.1 personal site (ncurwen.dev): home, experience, garden photo log, contact form
- Hotwire frontend: Turbo 8 with morph rendering + Stimulus. JS bundled with esbuild (`jsbundling-rails`), CSS via Tailwind CLI + DaisyUI (`cssbundling-rails`), Propshaft assets
- ViewComponent for reusable UI (`app/components`, with `*_tag` forwarders in `ComponentHelper`)
- SQLite for everything (primary, Solid Cache, Solid Queue, Solid Cable)
- NOT deployed via Kamal. Deployed via Dokploy, which builds the `Dockerfile` on push to `main`. Production infrastructure (image, Dokploy, Cloudflare) is documented in `docs/infrastructure/`. Keep it current when changing the Dockerfile, production config, or hosting setup.
- `README.md` is the GitHub profile README, not project docs.

## Commands

```bash
bin/dev                        # Rails + JS watch + CSS watch
bin/ci                         # Setup, RuboCop, audits, Brakeman, tests
bin/rails test                 # Unit, component, controller tests
bin/rails test:system          # Browser tests (Cuprite)
bin/rails garden:derivatives   # Build the garden photo WebP copies (FORCE=1 to rebuild all)
```

## Garden photos

Originals live in `app/assets/images/garden/<year>/`. Resized WebP copies are generated, never committed: in development with `bin/rails garden:derivatives`, and in production on their own `Dockerfile` layer. See `docs/infrastructure/docker-image.md#garden-photo-derivatives`.
