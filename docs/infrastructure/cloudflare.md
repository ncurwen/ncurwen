# Cloudflare

## Verified (live site, 2026-12-04)

- **DNS**: `ncurwen.dev` uses Cloudflare nameservers, and the apex is proxied (it resolves to Cloudflare anycast).
- **HTTP/3** is advertised.
- **`http://` is not redirected**: `http://ncurwen.dev/` returns 200 over plain HTTP. Rails' `force_ssl` is off and Cloudflare's *Always Use HTTPS* isn't on (see [Opportunities](#opportunities)).
- **HTML is never edge-cached**: Rails sends `cache-control: max-age=0, private, must-revalidate` with a session cookie, and Cloudflare reports `cf-cache-status: DYNAMIC`. This is correct. Every page carries a per-request CSP nonce and a CSRF token, and `/contact` uses Turnstile, so a cached copy would be wrong for the next visitor.
- **Digested assets are edge-cached**: `/assets/*` returns `public, max-age=31556952` with `cf-cache-status: HIT`. `.css`, `.js`, `.webp` and `.jpg` are all extensions Cloudflare caches by default, so **no Cache Rule is needed**. CSS comes back gzip even when the browser offers brotli, because Cloudflare passes Thruster's gzip through.
- **Turnstile** guards the contact form. Its keys are in credentials.

## Garden photos (check after deploying `garden-thumbnails`)

The gallery serves WebP derivatives built into the image (see [Docker image → Garden photo derivatives](docker-image.md#garden-photo-derivatives)). From that branch on, fingerprinted assets also send `immutable`, so browsers stop revalidating them.

**Dashboard settings** (ncurwen.dev zone):

1. **Caching → Tiered Cache**: enable **Smart Tiered Caching Topology** (free). On an edge miss, Cloudflare then asks an upper-tier data centre before coming back through the tunnel to the server.
2. **Speed → Optimization → Content Optimization**: turn **Early Hints** on. Cloudflare then sends the `Link` headers Rails already emits for CSS and JS as a 103 response, before the page itself.
3. **Speed → Optimization**: make sure **Rocket Loader is off**, because it rewrites script tags and breaks Turbo, Stimulus and the CSP nonce. Leave **Polish** and **Mirage** off, since the images are already optimised at build time.
4. **Caching → Configuration → Browser Cache TTL**: should be *Respect Existing Headers*. Any other value overrides the app's `max-age`.
5. **Don't** add a Cache Rule that caches HTML (see above).

No purge is needed after a deploy: every changed image gets a new fingerprinted URL, and HTML isn't edge-cached.

**Verify:**

- Copy a `…large-<digest>.webp` URL from `/garden` and run `curl -sI` on it twice. You should see `cache-control: public, max-age=31556952, immutable`, and `cf-cache-status: HIT` on the second request.
- `/garden/<photo id>` returns 200 with an `og:image` meta tag, and `/garden/nope` returns 404.
- Paste a photo link into a chat app: the preview should show the photo.

## Tunnel and Zero Trust

Traffic arrives through a Cloudflare Tunnel.

To confirm:
- Where `cloudflared` runs (as a Dokploy service, a host systemd unit, or another container), and whether it is the same tunnel as AgilePanda.
- The ingress rules: which hostnames go to which origin. Is it Traefik on `:80`, or the container directly?
- The SSL/TLS mode, and any WAF, cache or redirect rules.

## Opportunities

- **Redirect to HTTPS**: turn on **SSL/TLS → Edge Certificates → Always Use HTTPS**. That's the smallest change. The alternative is `force_ssl` in Rails, which also sends HSTS and so commits the domain to HTTPS.
- **Compression**: serve brotli or zstd from the edge rather than passing Thruster's gzip through.
