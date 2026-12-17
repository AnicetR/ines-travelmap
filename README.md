# Trip Map Studio

An Electron desktop app for building client trip maps (days, places, hikes, trains, car and taxi legs) and exporting each trip as a standalone static website, optionally behind a password page. See [PLAN.md](PLAN.md) for scope and status.

## Run it

```bash
pnpm install
pnpm build:viewer        # the client viewer, copied into every export

# In a browser (fastest loop): two terminals
pnpm dev:server          # http://127.0.0.1:8787  (token "dev", data in ./.data)
pnpm dev:editor          # http://127.0.0.1:5173

# As the desktop app
pnpm --filter @tms/editor build
pnpm dev:desktop         # fetches Electron's better-sqlite3 into apps/desktop/native on the first run

pnpm test                # vitest (Node's better-sqlite3 build stays in node_modules; Electron uses its own copy)
```

**Independent markers** are points of interest that sit beside a route instead of splitting it: on a hike from A to B that passes A1, A2 and A3, the leg stays A → B (one distance, one elevation profile) and the three sights are markers with their own photo and description. Add one from the map's right-click menu, the "+ Independent marker" button, a search result's "Marker" button, the Inspector checkbox, or `add_place` with `independent: true`. A marker is a place with `independent: true` in the schema; no leg can start or end at it, and it is drawn as a small round badge, indented in the day list. New markers go right after the selected item, and can be dragged to reorder.

Search covers more than hotels: train and tram stations, bus stops and terminals, ports and ferry terminals, cable cars, airports, taxi stands, car and bike rental, trailheads, restaurants, viewpoints, onsen, shrines, attractions, shops, ATMs, pharmacies, toilets and tourist information. The list lives in `packages/shared/src/place-types.ts` and drives the Nearby tab, the type filter next to the search box, the pins and the MCP tools. Searching by name within a type goes through Overpass, around the map centre.

Routing needs no key. Car legs use OSRM and walks and hikes use Valhalla, both on the free FOSSGIS servers behind openstreetmap.org, with hike elevation from Open-Meteo and trains from Overpass. Requests to the FOSSGIS servers go through one queue that waits 1.5 s between requests (`apps/server/src/providers/throttle.ts`), so re-routing several legs takes a moment. Geoapify and openrouteservice stay available as optional upgrades in **Settings**. If every router fails, a leg falls back to a straight line.

## Import a place from Google Maps

Select a place, then in the Inspector: **Open in Google Maps** opens its GPS point in your browser. Pick the place there, copy the link and paste it in the box below the button. The editor fills the fields that are still empty (local name, address, phone, website, and the kind when it was "Place"), adds Google's main photo, and stores the link as the place's "Open in Google Maps" link. A name you typed is kept; "New place" and "New marker" are replaced. If Google's pin is more than 300 m from your marker you get a warning, in case the wrong place was copied.

It reads the page the way a browser shows it: `apps/server/src/providers/gmaps.ts` loads the link in a headless Chrome (Chrome, Edge, Chromium or Brave must be installed; `TMS_CHROME` points to a specific one) and takes the details from the rendered page, because Google has no key-less API and the plain HTML is an empty shell. `maps.app.goo.gl` short links work too. It takes 5 to 10 seconds, only runs in the editor, and is an internal convenience that does not follow Google's terms; nothing of it ships in the exported site. If Google changes its page, `parseMapsDom` is the one function to adjust (its test uses a saved excerpt of a real page).

## Publish to Cloudflare Pages

**Export** can also upload a trip straight to a subdomain of one of your Cloudflare domains (`apps/server/src/publish.ts`, `providers/cloudflare.ts`). Each trip gets its own Pages project (`tms-<sub>-<domain>`), a Direct Upload deployment, the subdomain attached to the project, and a proxied CNAME in the domain's DNS. An existing DNS record is never overwritten. The last target is remembered per trip. Publishing again replaces the site; files that did not change are not uploaded twice. Nothing is removed from Cloudflare by the app: to unpublish, delete the project in the dashboard.

One-time setup on Cloudflare:

1. The domain must be on Cloudflare (its nameservers point to Cloudflare, zone status Active).
2. My Profile → API Tokens → Create Custom Token, with: **Account · Cloudflare Pages · Edit**, **Zone · DNS · Edit**, **Zone · Zone · Read**. Scope the zone permissions to the domain you will publish on.
3. Paste the token in **Settings → Publishing**. It is stored encrypted, never shown again, and never goes into a seed. The account id is looked up from the token; enter it in Settings only if the token sees several accounts.

Free plan limits that matter here: 20,000 files and 25 MiB per file per site, 100 projects per account. The site only asks for a password if you set one; photos never are.

## Move a trip to another computer

In the trip manager, **Save as zip** on a trip card downloads `<trip>.tripmap.zip`: the editable trip (days, places, legs, stats settings, export passphrase) and its photos. On the other computer, **Import zip** (top right) adds it to the list. An import never overwrites: if a trip with the same id is already there, it comes in as a separate copy "(imported)". The zip holds the passphrase in clear text, so keep it private. This is not the website zip from **Export**, which the importer refuses (`apps/server/src/archive.ts`).

## Distance, duration and elevation on the customer site

The leg figures are estimates, so they are off by default. In **Export** (also used by Publish and Preview) tick what the website should show: distance (and the day's walking distance), duration, elevation (ascent, descent, profile chart). Anything left unticked is removed from the exported `trip.json`, not only hidden. The editor always shows everything. Over MCP: `update_trip` with `showStats`.

## Seed (what a new install starts with)

A fresh data folder starts with a trip and your router and server settings, so the app opens ready to use. `pnpm seed:export` writes them to `apps/server/seed/` from the current data (the most recently edited trip, or `--trip <id|title>`). It never includes API keys or a trip's export passphrase. The seed is applied once per data folder: it adds trips that are not there yet and fills settings that are not set, never overwrites, and does not come back after you delete the trip.

`pnpm build:macos` builds the installer: `apps/desktop/release/Trip Map Studio-<version>-<arch>.dmg`, with the app icon from `apps/desktop/build/icon.icns` (replace `icon.svg`/`icon.icns` there to change it). Opening the DMG shows a drag-to-Applications window; its background is drawn by `pnpm --filter @tms/desktop dmg:background` (`scripts/make-dmg-background.mjs`) and the icon positions are `dmg.contents` in `apps/desktop/package.json`. It builds the viewer and editor first and is unsigned unless a Developer ID certificate is in your keychain, so on another Mac the first launch needs right-click → Open.

`pnpm --filter @tms/desktop dist` (and `build:macos`) bundles the seed into the app and stops with a message if none has been exported. The seed folder is git-ignored because it holds a real trip and this repository is public. The dev server (`pnpm dev:server`) and `pnpm dev:desktop` use it too when their data folder is new.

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
