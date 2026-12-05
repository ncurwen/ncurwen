# Infrastructure

How ncurwen.dev runs in production. Each page separates what has been **verified** (from the repo or the live site, with a date) from what is still **to confirm**, so the docs never claim more than we know.

| Page | Covers |
|---|---|
| [Docker image](docker-image.md) | How the image is built, the garden photo derivatives, what the container needs at runtime |
| [Dokploy](dokploy.md) | The Dokploy application, deploy flow, volumes, backups |
| [Cloudflare](cloudflare.md) | DNS, the tunnel, edge caching, dashboard settings, Turnstile |

## At a glance

- **One container** runs everything: Thruster in front of Puma, with the Solid Queue supervisor inside Puma when `SOLID_QUEUE_IN_PUMA` is set.
- **All state lives under `/rails/storage`**, which must be a persistent volume: four SQLite databases (primary, cache, queue, cable).
- **Cloudflare sits in front**: it handles DNS, TLS, edge caching of assets and Turnstile. Traffic reaches the server through a Cloudflare Tunnel.
- **Deploys**: a push to `main` makes Dokploy build the `Dockerfile` on the server and replace the container. GitHub Actions runs CI on the same push, but nothing makes the deploy wait for it (see [Deploy flow](dokploy.md#deploy-flow)).
- **Kamal is not used.** `config/deploy.yml` and the Kamal lines in `.dockerignore` are leftovers from the Rails template (see the [Docker image backlog](docker-image.md#backlog)).

## Request path

```mermaid
flowchart LR
  B[Browser] -->|HTTPS / HTTP3| CF[Cloudflare edge<br/>TLS · cache · Turnstile]
  CF -->|Tunnel| CFD[cloudflared]
  CFD -.->|to confirm| TR[Traefik<br/>Dokploy]
  TR -->|HTTP :80| TH[Thruster]
  TH -->|:3000| P[Puma + Solid Queue]
  P --> DB[(SQLite x4<br/>/rails/storage)]
```

TLS ends at Cloudflare's edge, and every hop after the tunnel is plain HTTP. That is why `config/environments/production.rb` sets `assume_ssl`. Unlike AgilePanda, `force_ssl` is off, so Rails neither redirects to HTTPS nor sends HSTS (see [Cloudflare → Opportunities](cloudflare.md#opportunities)).

Outbound services the app depends on:

| Service | Used for | Configured in |
|---|---|---|
| SMTP2GO | Contact form mail (`mail.smtp2go.com:587`), sent with `deliver_later` | `production.rb`, credentials `smtp.*` |
| Cloudflare Turnstile | CAPTCHA on the contact form | `config/initializers/cloudflare_turnstile.rb`, credentials `cloudflare_turnstile.*` |
| Rollbar | Error reporting | `config/initializers/rollbar.rb`, credentials `rollbar.access_token` |
