# Trip Map Studio

pnpm monorepo, all TypeScript. See README.md for commands and PLAN.md for scope.

- `packages/shared` is the single source of truth for the trip schema (`schema.ts`). Change it there, then the server, editor and viewer follow.
- The editor talks to the server through Hono RPC (`hc<AppType>`), typed from `apps/server/src/app.ts`. Keep route definitions chained so types flow.
- Routes are routed in the editor and saved in the trip. The exported viewer never calls a routing API.
- Place search runs Photon twice (`lang=en` and `lang=default`) and merges by OSM id, so every place can carry `name` (English) and `nameLocal` (Japanese). Keep search working in both languages.
- Routing defaults to the free FOSSGIS OSRM/Valhalla servers. Every request to them must go through `fossgisThrottle` (1.5 s between requests, one shared queue). Never call them directly.
- Password protection is a gate, not encryption: the exported site ships `access.json` (salted SHA-256) and asks for the password before showing the trip. `trip.json` and photos stay plain. Do not describe it as security.
- `better-sqlite3` is a native module with a different ABI in Node and in Electron. `node_modules` keeps the Node build (tests, dev server); the desktop app loads its own copy from `apps/desktop/native/` through `nativeBinding` (`pnpm --filter @tms/desktop prepare:native`). Never run `electron-rebuild` against `node_modules`.
- Do not commit `.data/`.
