# IberStop ingestion runner

Downloads the official fuel and charger feeds, normalises them and sends them in batches to the
API (`/v1/internal/ingest/*`). It holds no database credentials and no user data.

Repository secrets:

- `API_BASE_URL`: base address of the API, `https://…` (the scripts read it as `INGEST_API_URL`)
- `INGEST_API_SECRET`: the same value set with `wrangler secret put INGEST_API_SECRET --env production`
  (at least 32 random characters)

Run one job by hand: `npm run ingest -- prices|ev-es|ev-pt|ev-status [--file <copy>]`.

Once a month the `nearby` job reads the OpenStreetMap extracts from Geofabrik, finds the café, restaurant
and shop closest to each station and publishes the result in the `osm-nearby` release. By hand:
`python osm_extract.py <extract.osm.pbf> <features.jsonl>` and `npm run ingest -- nearby <features.jsonl>...`.
That file is derived from OpenStreetMap, © OpenStreetMap contributors, under the
[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

Only the chargers and the nearby places run on a schedule. Prices, markets and weather warnings are loaded by the
API itself; `prices` and `warnings` remain available as manual runs.

`src/vendor/` is generated from the private repository; do not edit it here.

GitHub disables scheduled workflows in a public repository after 60 days without commits.
