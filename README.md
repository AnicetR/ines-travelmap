# Trip Map Studio

An Electron desktop app for building client trip maps (days, places, hikes, trains, car and taxi legs) and exporting each trip as a standalone static website, optionally behind a passphrase. See [PLAN.md](PLAN.md) for scope and status.

## Run it

```bash
pnpm install
pnpm build:viewer        # the client viewer, copied into every export

# In a browser (fastest loop): two terminals
pnpm dev:server          # http://127.0.0.1:8787  (token "dev", data in ./.data)
pnpm dev:editor          # http://localhost:5173

# As the desktop app
pnpm --filter @tms/editor build
pnpm --filter @tms/desktop rebuild:native   # builds better-sqlite3 for Electron
pnpm dev:desktop
pnpm rebuild better-sqlite3                 # back to Node's build before running tests

pnpm test                # vitest
```

Search covers more than hotels: train and tram stations, bus stops and terminals, ports and ferry terminals, cable cars, airports, taxi stands, car and bike rental, trailheads, restaurants, viewpoints, onsen, shrines, attractions, shops, ATMs, pharmacies, toilets and tourist information. The list lives in `packages/shared/src/place-types.ts` and drives the Nearby tab, the type filter next to the search box, the pins and the MCP tools. Searching by name within a type goes through Overpass, around the map centre.

Routing needs no key. Car legs use OSRM and walks and hikes use Valhalla, both on the free FOSSGIS servers behind openstreetmap.org, with hike elevation from Open-Meteo and trains from Overpass. Requests to the FOSSGIS servers go through one queue that waits 1.5 s between requests (`apps/server/src/providers/throttle.ts`), so re-routing several legs takes a moment. Geoapify and openrouteservice stay available as optional upgrades in **Settings**. If every router fails, a leg falls back to a straight line.

## MCP server

`apps/mcp` is an MCP server (stdio) that lets an AI assistant use the app's own features: list, read and create trips, add days, places and legs, route a leg with the free routers, search places in English or Japanese, and export. It does not parse any file format: an assistant that reads a KML, GPX or itinerary itself builds the trip with these tools (`add_leg` accepts a `custom` geometry, so a path read from a file is kept exactly as given).

The tools run inside the running app (so they share its database and the 1.5 s routing throttle). The running app writes its port and token to `connection.json` in its data folder (readable by you only), and the MCP process reads it, so the app has to be open. The editor picks up changes made through the tools within a couple of seconds, and refuses to overwrite a trip that changed underneath it.

```bash
pnpm dev:server    # or open the desktop app
```

Claude Code picks the server up from `.mcp.json` in this folder. For other clients, run `pnpm --silent --filter @tms/mcp exec tsx src/index.ts` from this folder as a stdio server. Tools: `list_trips`, `get_trip`, `create_trip`, `update_trip`, `delete_trip`, `add_day`, `update_day`, `remove_day`, `add_place`, `update_place`, `remove_item`, `add_leg`, `update_leg`, `reroute_leg`, `search_places`, `nearby_places`, `export_trip`.

## Layout

| Path | What |
|---|---|
| `packages/shared` | zod schemas, geo helpers, crypto, pins, leg styles, shared map layers, sample trip |
| `apps/server` | Hono API, SQLite, photos, search, routing, train routing, exporter |
| `apps/editor` | Vue 3 editor |
| `apps/viewer` | Vue 3 client viewer, built once and copied into exports |
| `apps/mcp` | MCP server (stdio) forwarding to the running app's tools |
| `apps/desktop` | Electron main and preload |
