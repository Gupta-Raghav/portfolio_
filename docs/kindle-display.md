# Kindle display (`/kindle/`)

A standalone, unlinked page for sending a photo to a jailbroken Kindle 7 (600x800, 16 grays).
The browser rotates, crops or fits, grayscales and dithers the image, then uploads a 600x800 PNG.
The Kindle polls `GET /api/kindle?k=<device key>` every 30 s with `curl`.

## Configuration (Vercel project, Production and Preview)

| Variable | Value |
|---|---|
| `KINDLE_READ_WRITE_TOKEN` | Created by connecting a new **private** Blob store with env prefix `KINDLE`. Do not reuse the Cocoa stores. |
| `KINDLE_DEVICE_KEY` | Random secret (>= 32 chars), used only by the Kindle. |

Uploads are intentionally open to anyone (it is a toy); the API only accepts a 600x800 PNG up to 2 MB.
Missing configuration returns 503 (fail closed).

## Cost

Private Blob reads count as Simple Operations (10k/month on Hobby), and a 30 s poll is about 86k requests/month.
The GET response is cached on Vercel's CDN (`Vercel-CDN-Cache-Control`) with cache tag `kindle-current`;
each upload calls `invalidateByTag`, so only the first poll after an upload reaches Blob. That read uses `useCache: false`; Blob's own cache can serve the previous
version of an overwritten blob for up to 60 s, which would otherwise be re-cached at the CDN.
401/404/503 responses are `no-store` and never cached. The device key is part of the URL and therefore of the CDN cache key.

## Two Vercel projects

The repo deploys to two projects: `portfolio` (portfolio-nine-woad-49.vercel.app) holds the `kindle` Blob store,
and `guptaraghav` (guptaraghav.vercel.app) does not. On `guptaraghav.vercel.app`, `/api/kindle` is rewritten to the
`portfolio` project so uploads from either domain land in the same store and purge the same CDN cache.
The Kindle reads from portfolio-nine-woad-49.vercel.app directly; reading through the rewrite would be cached on
`guptaraghav`, which upload purges do not reach.
