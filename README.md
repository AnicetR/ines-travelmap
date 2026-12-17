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

Routing needs no key. Car legs use OSRM and walks and hikes use Valhalla, both on the free FOSSGIS servers behind openstreetmap.org, with hike elevation from Open-Meteo and trains from Overpass. Requests to the FOSSGIS servers go through one queue that waits 1.5 s between requests (`apps/server/src/providers/throttle.ts`), so re-routing several legs takes a moment. Geoapify and openrouteservice stay available as optional upgrades in **Settings**. If every router fails, a leg falls back to a straight line.

## Layout

| Path | What |
|---|---|
| `packages/shared` | zod schemas, geo helpers, crypto, pins, leg styles, shared map layers, sample trip |
| `apps/server` | Hono API, SQLite, photos, search, routing, train routing, exporter |
| `apps/editor` | Vue 3 editor |
| `apps/viewer` | Vue 3 client viewer, built once and copied into exports |
| `apps/desktop` | Electron main and preload |
