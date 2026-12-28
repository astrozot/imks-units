# Terra position relay

Address expected by Terra (`SHARE_RELAY` in `terra/config.js`):
`https://terra-share.marco-lombardi.workers.dev`.

Passes the last position of people sharing it in Terra to the friends who have
their link. No accounts. The position is encrypted on the phone, and the key is
only in the link's fragment, so the relay cannot read it.

Routes:

- `GET /health`: lightweight availability check.
- `PUT /p/<id>`: replaces the encrypted position (at most 2,048 bytes, once
  every 4 seconds) and says when it ends.
- `GET /p/<id>`: the encrypted position and its age, or 404.
- `DELETE /p/<id>`: forgets it at once.

`<id>` is the first 128 bits of the SHA-256 of a token that never leaves the
sharer's phone except to write or delete: a friend, who knows only the id and
the key, can do neither.

Each link is one Durable Object holding one position, never a history. An alarm
deletes it at the end chosen, and in any case after 7 days without an update.
The Worker's logs are off. Cloudflare still sees each request's internet address.

CORS permits the configured GitHub Pages origin and HTTP localhost/127.0.0.1
origins; this is not authentication against non-browser clients. The normal
Cloudflare quotas for Workers and Durable Objects apply.

To deploy in the project's existing Cloudflare account:

```sh
npx wrangler deploy --config workers/terra-share/wrangler.jsonc
```

Change `ALLOWED_ORIGINS` for another hosted app origin and `SHARE_RELAY` for
another Worker address. `node tests/terra-friends.mjs` runs the Worker's code in
memory, without contacting Cloudflare.
