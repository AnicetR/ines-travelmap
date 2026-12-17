# Trip Map Studio: plan and status

Scope, stack, data model and design follow the original lean plan: Electron + Vue 3 + Hono + SQLite, MapLibre on OpenFreeMap, Geoapify/openrouteservice routing, Overpass train routing and Nearby, Photon search, static export with optional AES-GCM encryption of `trip.json`.

## Decisions taken for the open questions

1. Hosting: export is a plain static folder and zip, host-agnostic; Cloudflare Pages is built in as an optional one-click target.
2. Regions: designed for Japan first (Photon and Overpass work worldwide).
3. Languages: **place search and names are bilingual (English + Japanese)**. Page text is English for now.
4. Quote button: `cta` lives in the trip data.

## Status

| Milestone | State |
|---|---|
| 1 Scaffold (monorepo, shared schemas, Hono + SQLite + RPC, Electron shell) | Done. Electron shell builds; not launched in the build environment |
| 2 Viewer (layout, day layers, scroll sync, pins, cards, mobile, password gate) | Done, checked in browser |
| 3 Editor (trips, days, places, legs, search, photos, preview, autosave, undo/redo) | Done, checked in browser |
| 4 Routing (OSRM + Valhalla by default, Geoapify/ORS optional, GPX, via points, train on Overpass) | Done for car and hike, checked live in the editor, keyless, with a shared 1.5 s throttle. Train routing on real Overpass data and via-point dragging not yet checked live |
| 5 Nearby | Implemented. Public Overpass was returning 502 when tried, mirror fallback added |
| 6 Export (public, password, zip) | Done. Unlock verified in browser |
| 7 Publish to Cloudflare Pages | Implemented and tested against a fake Cloudflare. Not yet run against the real API |

## Not done yet

- Playwright end-to-end test (unlock of an export is covered by hand and by vitest).
- Train routing against real Overpass data.
- Confirm with the FOSSGIS admins that the use is fine for client work (the terms mention fair use, 1 request/s, and no high-traffic sites).
- Packaging, signing, auto-update.
