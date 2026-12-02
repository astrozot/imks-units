# Terra tile relay

Deployed endpoint: `https://terra-tiles.marco-lombardi.workers.dev`.

Terra's browser downloader uses this narrowly scoped Worker to set the
app-specific User-Agent required by
[OpenFreeMap's offline terms](https://openfreemap.org/tos/). Browser Fetch
cannot reliably set that header. Users choose and download areas directly
inside Terra; no map preparation service, account or API key is needed.

Routes:

- `GET /health`: lightweight availability check.
- `GET /tilejson`: the current OpenFreeMap planet TileJSON.
- `GET /tiles/<snapshot>/<z>/<x>/<y>.pbf`: tiles from the fixed
  `https://tiles.openfreemap.org/planet/` upstream, restricted to zooms 0–14,
  valid coordinates, and a 2 MB maximum decoded response per tile.

Requests carry
`Terra-imks-units/1.0 (+https://astrozot.github.io/imks-units/terra/)`.
The Worker permits the configured GitHub Pages origin and HTTP localhost/
127.0.0.1 origins for local previews. It is not an arbitrary URL proxy and
stores no visitor records or map data. Redirects are rejected. CORS is origin
restricted; this is not authentication against non-browser clients.

The client enforces each user-started download's 3,000-tile/50 MB vector
budget and at most four concurrent requests. It conservatively reserves
maximum response sizes before dispatch. The relay has no paid storage
bindings, secrets or queue/database dependencies. Normal Cloudflare Worker
request quotas still apply; service availability is not guaranteed.

To redeploy using the project's existing Cloudflare account:

```sh
npx wrangler deploy --config workers/terra-tiles/wrangler.jsonc
```

Change `ALLOWED_ORIGINS` for another hosted app origin and set `TILE_RELAY`
in `terra/config.js` when deploying under a different Worker address.
`node tests/terra-relay.mjs` verifies routing, CORS, User-Agent and response
size bounds without contacting providers.
