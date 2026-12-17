# Désordre Radio — project context

A 24/7 webradio. **AzuraCast** (installed separately with its official
installer) runs everything on air. **Strapi** holds editorial content. A
**TanStack Start** frontend has a **player docked at the bottom of every page**
that keeps playing across navigation.

This file is the durable source of truth for the project. The frontend has its
own `frontend/AGENTS.md` containing the **TanStack Intent skill map** — read it
before changing TanStack Router/Start code.

---

## Repository layout

```
desordre-radio/
├── frontend/            TanStack Start (React 19, SSR via Nitro node-server)
├── backend/             Strapi 5 CMS — shows, replays, articles, authors, categories
│   └── scripts/seed.js  demo content (seed-data.json), `npm run seed`, idempotent
├── Caddyfile            reverse proxy + automatic TLS (the only HTTP entrypoint)
├── docker-compose.yml   site stack: caddy + strapi + frontend
├── docker-compose.dev.yml  local dev: Strapi (develop) on :1337 + AzuraCast on :8080
└── .env.example         domains, AzuraCast station, Strapi secrets
```

There is **no custom radio code**. Do not reintroduce a worker, Liquidsoap
scripts or Icecast config. Scheduling, rotation, live and fallback are all
configured in the AzuraCast UI.

---

## Architecture (single VPS)

```
  Caddy :80/:443 (TLS)
   ├── SITE_DOMAIN   → frontend:3000   (TanStack Start SSR)
   ├── CMS_DOMAIN    → strapi:1337     (admin + REST, SQLite, local uploads)
   └── RADIO_DOMAIN  → host:8080       (AzuraCast: admin, API, SSE, /listen/)

  AzuraCast (/var/azuracast, own compose project, own updates)
   ├── Liquidsoap autoDJ: playlists (rotation, scheduled, once-at-time), fallback file
   ├── Streamers/DJs → harbor :8005 → overrides autoDJ automatically
   ├── Icecast → /listen/<station>/radio.mp3 (via AzuraCast web proxy)
   └── Now playing → /api/nowplaying/<station> + Centrifugo SSE /api/live/nowplaying/sse

  Browser
   ├── <audio> ← RADIO_DOMAIN/listen/<station>/radio.mp3
   ├── now-playing ← AzuraCast REST seed, then SSE push (use-now-playing.ts)
   ├── replays ← SoundCloud widget iframe (Replay.soundcloudUrl)
   └── shows/replays/journal ← Strapi REST
```

### Frontend ↔ AzuraCast
- `frontend/src/lib/player/radio-config.ts` builds the stream URL from
  `VITE_AZURACAST_URL` + `VITE_AZURACAST_STATION` (or `VITE_RADIO_STREAM_URL`
  override). Without AzuraCast it falls back to a public demo stream.
- `frontend/src/lib/player/use-now-playing.ts` seeds from
  `/api/nowplaying/<station>`, then subscribes to the Centrifugo SSE channel
  `station:<station>`. Frames are `{connect: {subs: {…: {publications}}}}` on
  connect and `{pub: {data: {np}}}` on change; `np` is AzuraCast's NowPlaying
  payload (`now_playing.song`, `now_playing.playlist`, `live.is_live`,
  `live.streamer_name`, …). The player shows it even before playback starts.
- `frontend/src/lib/player/use-on-air-show.ts` matches the on-air playlist to a
  Strapi show's `azuracastPlaylist` field (case-insensitive). Strapi keeps that
  field equal to the show title and to the playlist name (see below). A match brings the
  show's title and cover into the player. AzuraCast has no per-playlist art.
- `frontend/src/data/loaders/schedule.ts` reads `/api/station/<station>/schedule`
  **server-side** (no CORS rule needed; `[]` on failure). It
  is kept for a future station schedule page. It only looks ~2 days ahead, so
  the per-show "next airing" does **not** use it: `use-next-slot.ts` reads the
  show's Strapi-computed `airings` (see below), evaluated after mount (no SSR
  "now" → no hydration mismatch). `NextSlot` shows it on show cards and on
  `/emissions/$slug`. The recurring "Rendez-vous" text is generated from the
  show's `schedule.rules` by `lib/slots.ts` (FR/EN; rules past their
  `endDate` are hidden).

### Strapi → AzuraCast sync (`backend/src/azuracast/`)
- One show = one playlist; **Strapi owns the link**. The real link is
  `Show.azuracastPlaylistId`; `azuracastPlaylist` mirrors the title because
  now-playing and the schedule only expose playlist *names*.
- `shows.ts`: a Document Service middleware on show create/update creates the
  playlist (no ID) or links + renames it (ID given) to the title, then writes
  both fields on the draft *and* published rows (`db.query`, which bypasses the
  middleware). AzuraCast errors refuse the save (`ApplicationError`).
  `reconcileShows` runs once at boot: links shows with no ID (by playlist name,
  else creates), renames drifted playlists back, unlinks deleted ones. No
  periodic reconcile on purpose. Playlists are never deleted from Strapi.
- **Schedule** (Strapi owns it; AzuraCast's Schedule tab is overwritten):
  Show has one JSON custom field `schedule` (`global::airing-calendar`):
  `{dates: [{date, start, end, title?, image?, media?}], rules: [...]}`. `dates` (one airing per day,
  station-local "YYYY-MM-DD"/"HH:MM", end < start = ends next day) is the
  source of truth. `rules` are the patterns the editor applied (`weekly` on
  `days`, `monthly` on `days` × `weeks` × every N months, each over
  `startDate`→`endDate`; `days` = ISO `[1..7]`, `weeks` = `[1..4]` or `-1` for
  last), kept **only** for the site's Rendez-vous text. No open-ended
  recurrence: a show stops airing after its last date until someone adds more.
  `schedule.ts` (pure, `npm test` in backend, also imported by the admin
  input) holds rule → dates expansion, validation and the mapping of each date
  to one AzuraCast item with `start_date = end_date`. The save middleware
  normalizes + validates (refuses with a readable error), PUTs the dates from
  yesterday on as `schedule_items` (replaced wholesale, skipped if equal) and
  writes `airings` (`{start, end}` ISO instants, station TZ from
  `/api/station/<st>`, plus `local`) on draft + published rows. A daily cron
  (`0 4 * * *`, `refreshSchedules`) drops past airings. The boot reconcile
  imports a hand-made AzuraCast schedule (next 3 months) into a show with no
  dates (into the draft); linking a playlist by ID does the same.
- **Admin UX** (no plugin to build): `global::airing-calendar` is registered
  server-side in `register()` (`admin-layout.ts`) and admin-side in
  `src/admin/app.tsx`; the input is `src/admin/components/AiringCalendarInput.tsx`:
  a pattern bar ("Add/Remove these dates") above a 2-month calendar where a
  click toggles a day (with the bar's times) and clicking a day's time edits
  that airing's times. Under it, an *Upcoming airings* list shows every coming
  date with its audio and an upload button per row (`AudioField`; filter
  "Only without audio"), plus *Listen*: `GET /azuracast/airing-audio/:id/preview`
  (admin) returns a signed URL (HMAC with `ADMIN_JWT_SECRET`, 6 h) to
  `GET /azuracast/airing-audio/:id/stream` (`auth: false`, signature checked),
  which relays AzuraCast `/file/<id>/play` with Range (seeking); an `<audio>`
  element can't send the admin token, hence the signature. Applied patterns show as removable tags (text only,
  dates stay). An edit-view side panel (`UpcomingAiringsPanel`) lists
  every upcoming date by month (♪ = has audio), read live from the form
  (`useForm`), with an "unsaved" warning.
- **Airing audio** (`media.ts`): a date's optional `media` is
  `{id, name, duration}`, the AzuraCast media ID of its file. **The file is
  stored only in AzuraCast** (folder `airings/`). The admin `AudioField`
  slices it into 10 MB chunks and POSTs them (FormData, `useFetchClient`) to
  `POST /azuracast/airing-audio`: an *admin* route added in `bootstrap`
  (`strapi.server.routes({type: 'admin'})`, `admin::isAuthenticatedAdmin`).
  Each chunk is relayed as a Flow.js chunk to AzuraCast `/files/upload`
  (AzuraCast nginx/PHP cap a request at 50 MB, hence chunks); after the last
  one Strapi finds the media by path and returns its ID to the form.
  `syncShowMedia` makes the show playlist hold **only the file of the
  current-or-next airing** (first airing whose end > now; none if it has no
  file). Runs in the save middleware and every 5 min (`azuracastAiringMedia`
  cron) so the file switches after each airing. Only for shows that use it
  (a date with `media`, or one of our files in the playlist); others keep a
  hand-managed playlist. The same cron adds the file of every airing that
  ended < 24 h ago to the **`Rediffusions`** playlist (found by name, created
  if missing: shuffle, unscheduled, i.e. general rotation; weight and other
  settings are the operator's, in AzuraCast), and tags files
  `artist = show title`, `title` = the airing's `title` (editable per row in
  *Upcoming airings*) or `"Diffusion du <date>"`, plus `text` (AzuraCast
  only rebuilds its song ID from `text`). A queued file is retagged when the
  title changes (AzuraCast's now-playing follows within a minute or two; the
  in-stream ICY metadata keeps what the track started with).
  The player hides its playlist/show label when it equals `artist`.
  A date's optional `image` (`{id, url, name}`, a Strapi media-library file
  picked with the upload plugin's `media-library` dialog) replaces the show
  cover: the player reads it from the on-air show's `airings[].local.image`
  (`RadioPlayer.tsx`), and `syncMediaArt` uploads it (else the show cover) as
  AzuraCast album art of the queued file and of each rediffusion (`POST
  /art/<media>`, Flow upload). What was sent is kept per media in the Strapi
  store (`plugin_azuracast_mediaArt`), so it is only re-sent on change.
  Nightly (`30 4 * * *`) `cleanupAiringMedia` deletes `airings/` files that
  no airing (past or upcoming) points to and no playlist holds, uploaded
  > 24 h ago (replaced or abandoned uploads; a not-yet-saved one survives). The public Show API strips `media`
  (`api/show/controllers/show.ts`); `airings[].local` never has it.
  `applyAdminLayout` (bootstrap) writes labels, hints and rows into the
  content-manager configuration store and hides `airings` from the show form:
  edits made in "Configure the view" to these keys are reset at boot.
- **Admin home dashboard**: 8 widgets registered with `app.widgets.register`
  in `src/admin/app.tsx` `register()` (`bootstrap()` doesn't get `widgets`),
  components in `src/admin/components/dashboard/` (`data.tsx` = one shared
  fetch per endpoint, polled while mounted). Data: admin routes
  `GET /azuracast/dashboard` (60 s) and `GET /azuracast/now-playing` (15 s),
  `dashboard-route.ts`, with the pure parts in `dashboard.ts` (tested): next
  7 days, gaps ≥ 1 h (autoDJ), shows whose last date is ≤ 14 days away or
  that have none, audio shows' coming airings without a file, replays that
  are unpublished or have no SoundCloud URL, the last 7 days' airings
  (audio / `Rediffusions` / replay), and sync health (unlinked shows, deleted
  or renamed playlists). Shows are read from their **draft** rows. AzuraCast
  failures only empty the AzuraCast parts.
- **Calendar page** (`/admin/radio-calendar`, menu link added in `register()`
  with `app.addMenuLink`): `src/admin/pages/CalendarPage.tsx`, week view
  (24 h grid, overlapping airings in lanes, airings past midnight cut in two,
  "now" line) and month view, plus an agenda of the visible days; view and
  date are in the URL. Data: `GET /azuracast/calendar?from&to` (station-local
  days, ≤ 62), same draft rows as the dashboard. Colours are hashed from the
  show's documentId. Clicking an airing opens the show.
- `replays.ts` (cron every 5 min, `config/cron-tasks.ts`): for each `is_now`
  playlist slot of the schedule, creates a draft Replay for the matching show
  with `airedAt = slot start`, deduped on (show, airedAt). Drafts may omit the
  required `soundcloudUrl`: Strapi 5 only enforces `required` on publish.
- Off unless `AZURACAST_API_URL`, `AZURACAST_STATION` and `AZURACAST_API_KEY`
  are all set (compose derives the URL from `AZURACAST_UPSTREAM`).

### Frontend ↔ SoundCloud (replays)
- Replays (`api::replay.replay`, `/replays` on the site) are SoundCloud
  tracks: a Replay has a required `soundcloudUrl` (no audio upload).
  `frontend/src/lib/replay.ts` turns it into a `PlayerTrack` (`kind: 'replay'`).
  It was called Episode: its tables keep the name `episodes`
  (`collectionName`), see `backend/database/migrations/`.
- `player-context.tsx` drives two engines: `<audio>` for the live stream and
  **one persistent SoundCloud widget iframe** (`lib/player/soundcloud.ts`) for
  replays. The dock's play/pause/seek/volume go to whichever is current.
- On a replay page, `SoundCloudEmbed` renders an empty slot and the provider
  positions that same iframe over it, so the visible SoundCloud player and the
  dock are one instance (play in either, both update; playback survives
  navigation). Off replay pages the iframe is parked offscreen. If another
  replay is playing when a page opens, the slot offers to switch instead of
  cutting it.

### Languages (FR / EN)
- UI strings only (Strapi content is not translated). **Paraglide JS**:
  `frontend/messages/{fr,en}.json` (flat snake_case keys) compile to typed
  functions in `src/paraglide/` (generated, git-ignored): `m.nav_live()`.
  Config: `frontend/project.inlang/settings.json` + the Vite plugin.
- The URL is the locale: French at `/…` (base), English at `/en/…`. Route
  files stay canonical; `router.tsx` `rewrite` strips/adds the prefix, so every
  `<Link>` stays in the current language.
- First visit: `src/server.ts` redirects an unprefixed page request to `/en/…`
  unless the `PARAGLIDE_LOCALE` cookie says `fr`, or (no cookie) the browser's
  top `Accept-Language` is French. `/en/…` is never redirected.
- Header `LanguageSwitcher` → `useSwitchLocale()` (`lib/i18n.ts`): writes the
  cookie, pushes the localized URL **without reloading** (a reload would cut
  the stream). `__root.tsx` remounts the UI under `key={locale}` *inside*
  `PlayerProvider`, which never remounts. Never call `setLocale()` with its
  default reload. Anything rendered by `PlayerProvider` itself must follow the
  locale via `useLocale()` (see `IframeTitle`).
- Dates: `lib/format.ts` formats with `intlLocale()` (`fr-FR` / `en-GB`).

### Social previews (SEO)
`lib/seo.ts`: the root `head()` sets defaults (title, description, Open
Graph, `twitter:card` = `summary_large_image`, default image
`public/og-default.png`, 1200×630) plus `og:url`, canonical and hreflang
(fr/en/x-default) from the deepest match's pathname. Page routes return
`pageMeta({title, description, image, type})`; TanStack dedupes meta by
`name`/`property`, deepest route wins (link tags are *not* deduped, so they
stay in the root). Crawlers need absolute URLs: origin = `VITE_SITE_URL`,
Strapi images through `getStrapiMedia`. A replay without cover uses its show's.

### Content
All site content comes from Strapi; there is **no frontend fallback data**.
Shows (`/emissions`) are ordered by their latest replay's `airedAt`, computed
in `loaders/shows.ts` (Strapi can't sort on a relation aggregate); the home
page keeps the 3 most recently aired.
The home page tolerates a CMS outage (sections hidden); list/detail routes let
errors reach the error boundary. Demo content: `backend/scripts/seed.js`.

---

## Stack & how it was scaffolded

- **Frontend:** React 19 + TanStack Start/Router/Query (blog starter) + Strapi
  client + Tailwind v4. Default CLI toolchain (Vite 8, Vitest), pnpm. Production
  server = **Nitro** node-server (`.output/server/index.mjs`).
- **Backend:** Strapi 5.49 (TypeScript), **SQLite** (`/app/data/strapi.db`
  volume) and local uploads (`/app/public/uploads` volume). `config/database.ts`
  still switches on `DATABASE_CLIENT` if Postgres is ever needed (add `pg`).
- **Radio:** AzuraCast (official Docker install, not in this repo).
- **Edge:** Caddy (auto-TLS reverse proxy).

### Exact commands used
```bash
# Frontend scaffold (run in a scratch dir, then merged into frontend/):
npx @tanstack/cli@latest create my-tanstack-app --agent \
    --package-manager pnpm --tailwind --add-ons strapi,tanstack-query

# TanStack Intent (run inside frontend/):
npx @tanstack/intent@latest install   # writes frontend/AGENTS.md skill map
npx @tanstack/intent@latest list      # lists available skills

# Backend scaffold:
npx create-strapi@latest backend --no-run --typescript --use-npm \
    --skip-cloud --no-example --no-git-init --non-interactive --dbclient sqlite
```
> The `--tailwind` flag is deprecated/ignored (Tailwind is always on in Start).
> `zod` was NOT installed by the scaffold; routes use plain `validateSearch`
> functions instead of zod schemas.

---

## Environment variables

### Root `.env` (docker-compose) — see `.env.example`
- Domains/TLS: `CADDY_EMAIL`, `SITE_DOMAIN`, `CMS_DOMAIN`, `RADIO_DOMAIN`.
- `TZ` (default `Europe/Paris`): time zone of the Strapi and frontend
  containers (cron times, logs, SSR).
- AzuraCast: `AZURACAST_STATION` (station short name), `AZURACAST_UPSTREAM`
  (where Caddy and Strapi reach AzuraCast, default `host.docker.internal:8080`),
  `AZURACAST_API_KEY` (Strapi's show/playlist sync; empty = off).
- Strapi secrets: `APP_KEYS`, `API_TOKEN_SALT`, `ADMIN_JWT_SECRET`,
  `TRANSFER_TOKEN_SALT`, `JWT_SECRET`, `ENCRYPTION_KEY` (`openssl rand -base64 32`).

The frontend build args (`VITE_SITE_URL`, `VITE_STRAPI_URL`, `VITE_AZURACAST_URL`,
`VITE_AZURACAST_STATION`) are derived from those in `docker-compose.yml`.

### Frontend `.env.local` (local dev, inlined by Vite)
- `VITE_STRAPI_URL`, `VITE_AZURACAST_URL`, `VITE_AZURACAST_STATION`,
  optional `VITE_RADIO_STREAM_URL`, `VITE_SITE_URL` (default
  `http://localhost:3000`, absolute URLs of social previews).

---

## Running
See `README.md` for local dev and the full deploy procedure (AzuraCast install
on ports 8080/8443, then `docker compose up -d --build`, then AzuraCast settings).

---

## Key decisions
- **AzuraCast owns all broadcast logic.** It replaced a custom Hono worker,
  Liquidsoap script, Icecast config, Strapi track/live-session/now-playing types
  and a Strapi "radio control" plugin. Operators use the AzuraCast UI.
- **AzuraCast is installed with its official `docker.sh`, not inlined in our
  compose**, so it keeps its supported update and backup path. **Dev only**
  inlines it in `docker-compose.dev.yml` (same image, fixed `azuracast_*`
  volume names, optional git-ignored `.env.azuracast`, no updater container);
  dev Strapi reaches it at `http://azuracast:8080` and waits for its healthcheck.
- **Caddy is the single TLS edge**; AzuraCast runs on 8080 with LetsEncrypt off.
- **Strapi is editorial only**, on SQLite + local uploads: one file and one
  folder to back up, no Postgres/MinIO to run.
- **Player audio element lives in `PlayerProvider`** (above the router Outlet)
  so playback survives route changes — this is what keeps it docked everywhere.
- **Nitro node-server** for the frontend (canonical TanStack Start deploy).
- **Deploy = push to `main`.** GitHub Actions (`.github/workflows/deploy.yml`)
  builds the images (GHCR, `latest` + SHA) so the VPS never builds (CPU stays
  for Liquidsoap); `deploy.sh` on the VPS replaces only changed services:
  frontend via `docker rollout` (zero downtime, needs its healthcheck and no
  `container_name`/published ports), Strapi by restart (one instance only:
  crons + SQLite), Caddy holds requests meanwhile (`lb_try_duration`).
  Image names are duplicated in `docker-compose.yml` and `deploy.sh`.
- **CSS: Tailwind utilities + co-located CSS Modules, no SCSS.** Each
  component owns a `Component.module.css` next to it (camelCase class names,
  native nesting). `src/styles.css` holds only global things: Tailwind setup,
  design tokens + dark mode, base element styles, and classes shared across
  pages (`page-wrap`, `section-*`, `eyebrow`, `demo-button`, `prose-editorial`).
  `slice-host` is a global marker class (no styles) that makes a parent's hover
  slice a `SlicedImage` (desktop); images also start sliced and realign when scrolled into the middle of the viewport (all devices). Keyframes in modules are renamed too: read the scoped
  name from the module (see `Wordmark.tsx`).

## Gotchas
- `VITE_*` are **build-time** for the browser bundle; the frontend image takes
  them as Docker **build args**, so rebuild after changing domains.
- **Streams and SSE must not be buffered**: the Caddyfile sets
  `flush_interval -1` on the AzuraCast route.
- **CORS**: the site reads AzuraCast cross-origin. Caddy sets
  `Access-Control-Allow-Origin: https://SITE_DOMAIN` on `/api/nowplaying*` and
  `/api/live/*`, replacing whatever AzuraCast sends.
- Enable **High-Performance Now Playing Updates** in AzuraCast or the SSE feed
  is absent (the player then only shows the seeded value).
- The station **short name** must equal `AZURACAST_STATION`; the stream path
  assumes the default mount `radio.mp3`.
- Air times (`schedule.dates`) are in the **AzuraCast station's time zone**
  (Station → Edit Profile), not `TZ`: keep both on `Europe/Paris`. The site
  formats airing times in `Europe/Paris` (`STATION_TIME_ZONE`, `lib/format.ts`).
- Docker-published ports bypass `ufw`; filter AzuraCast's extra ports at the
  provider firewall.
- Frontend deps are **pinned** (no `"latest"`): pnpm re-resolves `latest`
  whenever the lockfile changes, which once pulled a TanStack plugin that
  broke Vitest. Upgrade TanStack packages together, deliberately.
- **Nitro**: use a release (`nitro` 3.x), not `nitro-nightly`. The 2025-10
  nightly from the scaffold made the production server (`.output/server`)
  `fetch` its own URL for every page (SSR loop, 100% CPU, timeouts) while
  `pnpm dev` worked fine. Check a production build (`pnpm build` +
  `node .output/server/index.mjs`) after touching Nitro/Start versions.
- pnpm 11 reads build-script approvals from `frontend/pnpm-workspace.yaml`
  (`allowBuilds`), **not** the old `package.json` `pnpm` field.
- Strapi public read permissions are granted at boot in `backend/src/index.ts`.
- `backend/types/generated/` is **committed**: `strapi build` type-checks
  `strapi.documents(...)` against it, and CI builds from a clean checkout.
  `strapi develop` regenerates it after a schema change: commit the diff.
- Vitest skips the Nitro plugin (`process.env.VITEST` in `vite.config.ts`):
  its dev environment crashes under Vitest.
- **Never unmount or move the SoundCloud iframe in the DOM**: that reloads the
  widget and cuts playback. Only restyle/reposition its host div.
- The seed script loads the compiled app from `backend/dist` (written by
  `strapi develop`/`build`); run it inside the Strapi container.
- Rename shows and edit air dates in Strapi, never in AzuraCast (overwritten
  at the next save/boot/daily refresh). Saving a *draft* already changes
  AzuraCast; the site's Rendez-vous text follows on publish. The seed creates
  playlists when the API key is set, and turns each seed show's `rules` into
  dates for the next 3 months.
- AzuraCast's `airings/` media folder belongs to Strapi (orphan files are
  deleted nightly), and so does the content of any show playlist that uses
  airing audio (other tracks are removed within 5 min). Don't rename the
  `Rediffusions` playlist (a new one would be created). An airing's file is
  only queued once the show is **saved** with it.
- Strapi trusts proxy headers (`config/server.ts`, `proxy.koa`) so secure admin
  cookies work behind Caddy.

## Next steps / TODO
- Install AzuraCast on the VPS, create the station, upload music, build playlists.
- "Recently played" UI from the NowPlaying payload's `song_history`.
- Full station schedule page (could read every show's `airings` from Strapi).
- Backups: AzuraCast scheduled backups + `strapi_data`/`strapi_uploads` volumes.
