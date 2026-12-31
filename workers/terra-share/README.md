# Terra position relay

Deployed endpoint (`SHARE_RELAY` in `terra/config.js`):
`https://terra-share.marco-lombardi.workers.dev`.

Passes the last position of people sharing it in Terra to their friends and
groups. No accounts. The position is encrypted on the phone, and the key is
only in the invitation (or, for earlier links, in the link's fragment), so the
relay cannot read it.

Groups (two friends are a group of two). A member's id is the first 128 bits of
the SHA-256 of a token sent as `Authorization: Bearer`; the group's id is its
creator's:

- `POST /g/<group>`: makes it, by its creator, for at most `max` members (30).
- `PUT /g/<group>`: a member sends what is new (`data`, a sealed position with
  its `expires`, or null to take it back; `info`, a sealed name) and gets
  everybody's. A new member adds the `invite` secret.
- `POST /g/<group>/invite`: a member allows an invitation, by its secret's hash,
  for a day at most.
- `DELETE /g/<group>`: leaves; `DELETE /g/<group>/<member>`: the creator removes
  somebody, which also ends all invitations.
- `PUT` and `GET /i/<id>`: a sealed invitation, for a day at most. Its id and key
  both come from the short code (PBKDF2, 600,000 rounds). A code has 40 bits:
  enough against guessing online, and slow work for whoever holds the storage.

Each group is one Durable Object, deleted when the last member leaves or after 60
days unused; each invitation is another.

Shares by link, from earlier versions of Terra:

- `PUT /p/<id>`: replaces the encrypted position (at most 2,048 bytes, once
  every 4 seconds) and says when it ends.
- `GET /p/<id>`: the encrypted position and its age, or 404.
- `DELETE /p/<id>`: forgets it at once.

`<id>` is the first 128 bits of the SHA-256 of a token that never leaves the
sharer's phone except to write or delete: a friend, who knows only the id and
the key, can do neither.

Each link is one Durable Object holding one position, never a history. An alarm
deletes it at the end chosen, and in any case after 7 days without an update.
`GET /health` is a lightweight availability check. The Worker's logs are off. Cloudflare still sees each request's internet address.

CORS permits the configured GitHub Pages origin and HTTP localhost/127.0.0.1
origins; this is not authentication against non-browser clients. The normal
Cloudflare quotas for Workers and Durable Objects apply.

To deploy in the project's existing Cloudflare account:

```sh
npx wrangler deploy --config workers/terra-share/wrangler.jsonc
```

Change `ALLOWED_ORIGINS` for another hosted app origin and `SHARE_RELAY` for
another Worker address. `node tests/terra-groups.mjs` and
`node tests/terra-friends.mjs` run the Worker's code in
memory, without contacting Cloudflare.
