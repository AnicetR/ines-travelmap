# Trip Map Studio: plan and status

Scope, stack, data model and design follow the original lean plan: Electron + Vue 3 + Hono + SQLite, MapLibre on OpenFreeMap, Geoapify/openrouteservice routing, Overpass train routing and Nearby, Photon search, static export with optional AES-GCM encryption of `trip.json`.

## Decisions taken for the open questions

1. Hosting: export is a plain static folder and zip, host-agnostic.
2. Regions: designed for Japan first (Photon and Overpass work worldwide).
3. Languages: **place search and names are bilingual (English + Japanese)**. Page text is English for now.
4. Quote button: `cta` lives in the trip data.

## Status

| Milestone | State |
|---|---|
| 1 Scaffold (monorepo, shared schemas, Hono + SQLite + RPC, Electron shell) | Done. Electron shell builds; not launched in the build environment |
| 2 Viewer (layout, day layers, scroll sync, pins, cards, mobile, password gate) | Done, checked in browser |
| 3 Editor (trips, days, places, legs, search, photos, preview, autosave, undo/redo) | Done, checked in browser |
| 4 Routing (Geoapify, ORS, GPX, via points, train on Overpass) | Implemented. Needs API keys; live routed result not yet checked |
| 5 Nearby | Implemented. Public Overpass was returning 502 when tried, mirror fallback added |
| 6 Export (public, password, zip) | Done. Unlock verified in browser |

## Not done yet

- Playwright end-to-end test (unlock of an export is covered by hand and by vitest).
- Train routing against real Overpass data.
- Geoapify terms check on storing route geometry.
- Elevation chart and DIN hiking time on a real routed hike.
- Packaging, signing, auto-update.
