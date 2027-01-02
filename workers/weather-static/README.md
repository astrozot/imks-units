# Forecast packs for Terra's weather layers

**No longer used by the pages** (since January 2027): they read Open-Meteo's open data
themselves ("Forecasts on the map" in `terra/README.md`). Once a version with that is published, and
the devices have had some days to update, the workflow can be disabled (Actions → Weather pack →
Disable workflow, or delete the variable `WEATHER_PACK_URL`) and the Worker deleted. To go back to packs, run it
again and set `WEATHER_PACK` in `terra/config.js` to the Worker's address.

Static files made by `tools/weather-pack.mjs` (see "Forecasts on the map" in
`terra/README.md`), published every time a model has a new run by the
GitHub Actions workflow `.github/workflows/weather-pack.yml`, which looks
once an hour.

## Setting it up

1. Make a pack and publish it by hand once, which creates the Worker (the
   first command puts Open-Meteo's file reader in a folder outside this
   repository, any will do):

   ```sh
   npm install --ignore-scripts --prefix ~/src/weather-reader @openmeteo/file-reader
   node tools/weather-pack.mjs --reader ~/src/weather-reader
   npx wrangler deploy --config workers/weather-static/wrangler.jsonc --assets "$PWD/terra/weather-data"
   ```

   Wrangler prints its address, `https://terra-weather.<account>.workers.dev`.
2. In Cloudflare, create an API token from the "Edit Cloudflare Workers"
   template, limited to this account.
3. In the GitHub repository, Settings → Secrets and variables → Actions:
   secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and variable
   `WEATHER_PACK_URL` with the address. Without the variable the workflow
   does nothing.
4. Run the workflow once by hand (Actions → Weather pack → Run workflow).
5. The published Terra reads the address in `WEATHER_PACK`
   (`terra/config.js`): change it there if the Worker moves.

## Limits (checked December 2026)

- **GitHub Actions**: standard runners are free in public repositories; a job
  may last 6 hours (this one stops itself after 20 minutes), 20 at a time.
  Scheduled runs can be late, and GitHub turns them off after 60 days without
  activity in the repository. GitHub's terms rule out using Actions as a
  content delivery network or a serverless back end: Actions only make and
  publish the files, visitors never reach them.
- **Cloudflare static assets**: requests free and unlimited; at most 20,000
  files of 25 MiB in a version.

Each deployment replaces every file, so a pack carries the files of the one
before it (`kept` in `latest.json`) for pages that are still using them.
