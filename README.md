# Désordre Radio

A 24/7 webradio: **AzuraCast** runs the radio (autoDJ, scheduling, live DJs,
stream, now-playing), **Strapi** holds the editorial content (shows, replays,
articles), and a **TanStack Start** site has a player that **stays docked at the
bottom of every page** and keeps playing across navigation.

```
frontend/   TanStack Start (React 19, SSR) — site + persistent player + replay/journal
backend/    Strapi 5 CMS — shows, episodes, articles (SQLite + local uploads)
Caddyfile   TLS + routing for site / CMS / AzuraCast
```

## Local development
```bash
cd frontend && pnpm install && pnpm dev   # http://localhost:3000
```
The dev backend (Strapi in develop mode + AzuraCast) is one command; seed
Strapi with demo content once (idempotent, safe to re-run):
```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d   # Strapi :1337/admin, AzuraCast :8080
docker compose -f docker-compose.yml -f docker-compose.dev.yml exec strapi npm run seed
```
- AzuraCast: on first start, create the admin and a station with short name
  `AZURACAST_STATION`, then an API key in `AZURACAST_API_KEY` (root `.env`)
  for the show ↔ playlist sync. Strapi reaches it at `http://azuracast:8080`.
- Optional `.env.azuracast` (git-ignored) holds AzuraCast settings, e.g.
  `MYSQL_PASSWORD` when reusing the volumes of an earlier standalone install
  (the `azuracast_*` volume names are fixed for that).
- Update AzuraCast: `… pull azuracast && … up -d azuracast` (same `-f` flags).
- Frontend: `VITE_AZURACAST_URL=http://localhost:8080` in
  `frontend/.env.local` for the stream and live now-playing.

Without Strapi the home page still shows the live hero and player; the
replay and blog pages show an error.

## Deploy (one VPS)

DNS: point `SITE_DOMAIN`, `CMS_DOMAIN` and `RADIO_DOMAIN` at the server.

**1. Install AzuraCast** (official installer) on HTTP port **8080** / HTTPS
**8443**, so Caddy can own 80/443:
```bash
sudo mkdir -p /var/azuracast && cd /var/azuracast
sudo curl -fsSL https://raw.githubusercontent.com/AzuraCast/AzuraCast/main/docker.sh > docker.sh
sudo chmod a+x docker.sh
sudo ./docker.sh install        # answer "yes" to customize ports: HTTP 8080, HTTPS 8443
```
If you missed the prompt, set `AZURACAST_HTTP_PORT=8080` and
`AZURACAST_HTTPS_PORT=8443` in `/var/azuracast/.env`, then
`docker compose down && docker compose up -d` in that folder.

**2. Start the site stack:**
```bash
git clone … && cd desordre-radio
cp .env.example .env            # domains + Strapi secrets (openssl rand -base64 32)
docker compose up -d --build
```

**3. Configure AzuraCast** at `https://RADIO_DOMAIN`:
- Create the admin account and a station whose **short name** matches
  `AZURACAST_STATION` in `.env`.
- *System Settings*: Base URL `https://RADIO_DOMAIN`; keep **Use Web Proxy for
  Radio** and **High-Performance Now Playing Updates** on; leave LetsEncrypt
  off (Caddy handles TLS).
- Create an **API key** (*My Account → API Keys*), put it in `.env` as
  `AZURACAST_API_KEY`, then `docker compose up -d strapi` to load it.
- Upload music, build the general rotation playlist, add a fallback file, and
  create **Streamer/DJ** accounts for live shows.

**4. Strapi**: create the admin at `https://CMS_DOMAIN/admin`, then add shows,
episodes (a SoundCloud URL each) and articles. For demo content instead:
`docker compose exec strapi npm run seed`.

**Shows ↔ AzuraCast** (needs `AZURACAST_API_KEY`): one show = one playlist,
and Strapi owns the link.
- Creating a show in Strapi creates its AzuraCast playlist (named after the
  show), set to *Sequential*, *Interrupt other songs* and *Only play one
  track at scheduled time*. To link a playlist that already exists, paste
  its ID (the number in its AzuraCast URL) in *Azuracast Playlist Id* before
  saving.
- Rename shows **in Strapi**: the playlist follows. A playlist renamed in
  AzuraCast is renamed back the next time Strapi starts.
- **Schedule the show in Strapi** (*Air times*): every week (pick days),
  monthly (pick days + 1st/2nd/3rd/4th/last week, optionally every N months
  from a start date) or once on a date. The *Upcoming airings* panel on the
  right lists what is planned. To change a single airing, add an *Exception*
  with its date: cancel it or move it (new date and/or times).
  Strapi writes the airings for the next 3 months into the playlist's
  AzuraCast schedule (refreshed nightly); don't edit it in AzuraCast.
- In AzuraCast you only add the show's tracks.
- While a show's slot is on air, Strapi creates a **draft episode** for it
  (show and air date filled in, checked every 5 min). Add the SoundCloud URL
  and publish.
- If AzuraCast can't be reached, Strapi refuses to save the show, so the two
  never silently drift apart.

Live shows: DJs connect their encoder (butt, OBS, Mixxx) to `RADIO_DOMAIN`
on the station's DJ port (**8005** for the first station) with their streamer
credentials. AzuraCast switches to them automatically.

### Ports
Open **80, 443** (Caddy) and **8005** (DJ input). AzuraCast also publishes its
own ports (8080/8443, 8000+ for direct Icecast, 2022 SFTP). Docker bypasses
`ufw`, so filter these at your provider's firewall if you want them closed.

### Updates & backups
- AzuraCast: `cd /var/azuracast && sudo ./docker.sh update`; backups are in
  *Administration → Backups* (schedule them there).
- Site: `git pull && docker compose up -d --build`. Back up the `strapi_data`
  (SQLite file) and `strapi_uploads` Docker volumes.

## Documentation
- **[AGENTS.md](./AGENTS.md)**: architecture, decisions and gotchas.
- **[frontend/AGENTS.md](./frontend/AGENTS.md)**: TanStack Intent skill map.
