# Désordre Radio

A 24/7 webradio: **AzuraCast** runs the radio (autoDJ, scheduling, live DJs,
stream, now-playing), **Strapi** holds the editorial content (shows, replays,
articles), and a **TanStack Start** site has a player that **stays docked at the
bottom of every page** and keeps playing across navigation.

```
frontend/   TanStack Start (React 19, SSR) — site + persistent player + replay/journal
backend/    Strapi 5 CMS — shows, replays, articles (SQLite + local uploads)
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
  `AZURACAST_STATION` and time zone `Europe/Paris`, then an API key in `AZURACAST_API_KEY` (root `.env`)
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
sudo curl -fsSL https://raw.githubusercontent.com/AzuraCast/AzuraCast/main/docker.sh -o docker.sh
sudo chmod a+x docker.sh
sudo ./docker.sh install        # answer "yes" to customize ports: HTTP 8080, HTTPS 8443
```
If you missed the prompt, set `AZURACAST_HTTP_PORT=8080` and
`AZURACAST_HTTPS_PORT=8443` in `/var/azuracast/.env`, then
`docker compose down && docker compose up -d` in that folder.

Before (or right after) installing, as root:
- `echo '{ "userland-proxy": false }' > /etc/docker/daemon.json && systemctl restart docker`:
  otherwise Docker starts one `docker-proxy` process per published port.
- Add swap (e.g. 4 GB `/swapfile`) so a memory spike can't freeze the box.
- Check `AZURACAST_STATION_PORTS` in `/var/azuracast/.env`: one station only
  needs `8000,8005,8006`. The installer once wrote a range starting at port
  0 (~2,500 ports, incl. 80): the server ran out of memory and Docker took
  minutes to start. If so, set it to `8000,8005,8006`, keep only those
  numeric lines under `ports:` in `docker-compose.yml`, then
  `docker compose up -d --force-recreate`.

**2. Start the site stack:**
```bash
git clone … && cd desordre-radio
cp .env.example .env            # domains + Strapi secrets (openssl rand -base64 32)
docker compose up -d --build
```

**3. Configure AzuraCast** at `https://RADIO_DOMAIN`:
- Create the admin account and a station whose **short name** matches
  `AZURACAST_STATION` in `.env`, with time zone **Europe/Paris** (same as `TZ`).
- *System Settings*: Base URL `https://RADIO_DOMAIN`; keep **Use Web Proxy for
  Radio** and **High-Performance Now Playing Updates** on; leave LetsEncrypt
  off (Caddy handles TLS).
- Create an **API key** (*My Account → API Keys*), put it in `.env` as
  `AZURACAST_API_KEY`, then `docker compose up -d strapi` to load it.
- Upload music, build the general rotation playlist, add a fallback file, and
  create **Streamer/DJ** accounts for live shows.

**4. Strapi**: create the admin at `https://CMS_DOMAIN/admin`, then add shows,
replays (a SoundCloud URL each) and articles. For demo content instead:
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
- **Schedule the show in Strapi** (*Air dates*), as a list of dates:
  - click a day on the calendar to add it (with the times of the bar above)
    or remove it; click an airing's time to change that one airing;
  - or fill the bar (every week on some days, or monthly on some days ×
    1st/2nd/3rd/4th/last week, every N months, from → until) and click
    *Add these dates* / *Remove these dates*. Applied patterns appear as tags
    and only feed the site's "Rendez-vous" text; the dates are what airs.
  Times are station-local; an end before the start ends the next day. There
  is no open-ended repeat: add more dates before the last one passes. The
  *Upcoming airings* panel on the right lists every planned date.
- On save (draft included), Strapi replaces the playlist's AzuraCast schedule
  with these dates; don't edit it in AzuraCast. A nightly job drops past
  dates. Publish for the site's "Rendez-vous" text to follow.
- **Audio of a pre-recorded airing**, also in Strapi: under the calendar,
  *Upcoming airings* lists every coming date with its file (or *No audio*;
  *Only without audio* filters the missing ones). *Upload a file* on a row,
  then save the show; *Listen* plays the file back from AzuraCast. The file goes straight to AzuraCast
  (folder `airings/`, in 10 MB chunks); Strapi keeps only its ID (♪ on the
  calendar and in *Upcoming airings*). The show's playlist always holds just
  the file of the airing on air or next, switched within 5 min after each
  airing ends; an airing with no file plays nothing from the playlist (live
  or rotation). Don't add tracks to a show's playlist in AzuraCast once it
  uses this: they are removed. Shows that never had a file keep their
  hand-managed playlist.
- **Rediffusions**: once an airing has ended, its file joins the
  *Rediffusions* playlist (created by Strapi: shuffle, unscheduled), so past
  airings play at random whenever no show is scheduled. Tune its mix with
  the music rotation by playlist **weight** in AzuraCast (or disable the
  music playlist for rediffusions only). Tagged "<Show> - <airing title>"
  for now-playing: the title typed on the row in *Upcoming airings*, else
  "Diffusion du <date>". The row's image (media library) replaces the show
  cover in the player and as the file's art in AzuraCast; without one, the
  show cover is used. To drop one, remove it from the playlist in AzuraCast
  (more than 24 h after its airing, else it is re-added). Aired files are
  kept; only replaced or abandoned uploads are deleted (nightly).
- While a show's slot is on air, Strapi creates a **draft replay** for it
  (show and air date filled in, checked every 5 min). Add the SoundCloud URL
  and publish: it appears under `/replays`.
- If AzuraCast can't be reached, Strapi refuses to save the show, so the two
  never silently drift apart.

Live shows: DJs connect their encoder (butt, OBS, Mixxx) to `RADIO_DOMAIN`
on the station's DJ port (**8005** for the first station) with their streamer
credentials. AzuraCast switches to them automatically.

### Ports
Open **80, 443** (Caddy) and **8005** (DJ input). AzuraCast also publishes its
own ports (8080/8443, 8000+ for direct Icecast, 2022 SFTP). Docker bypasses
`ufw`, so they are closed at the provider's firewall instead.

OVH **Edge Network Firewall** (Manager → IP → the VPS IP → *Edge Firewall*,
enabled). It is stateless, hence rule 0 for replies to outbound traffic:

| # | Action | Proto | Rule | For |
|---|---|---|---|---|
| 0 | permit | TCP | option *established* | replies (apt, GHCR, Let's Encrypt…) |
| 1–4 | permit | TCP | dest. port 22, 80, 443, 8005 | SSH, Caddy, DJ input |
| 5–6 | permit | UDP | source port 53, 123 | DNS, NTP replies |
| 7 | permit | ICMP | | ping, path MTU |
| 19 | deny | IPv4 | | everything else |

Closed from outside: 8080/8443 (Caddy reaches AzuraCast internally), 8000
(stream goes through `/listen/`), 8006 (Web DJ, proxied by AzuraCast), 2022
(SFTP: add a TCP 2022 rule to use it). IPv6 only exposes SSH.

### Updates & backups
- AzuraCast: `cd /var/azuracast && sudo ./docker.sh update`; backups are in
  *Administration → Backups* (schedule them there).
- Site: deployed automatically on push to `main` (below). Back up the
  `strapi_data` (SQLite file) and `strapi_uploads` Docker volumes.

### Auto deploy (push to `main`)
`.github/workflows/deploy.yml`: tests → builds the `frontend` and `strapi`
images on GitHub (tagged `latest` + commit SHA, pushed to GHCR) → SSH to the
VPS → `deploy.sh <sha>`, which `git pull`s, pulls the images and replaces only
what changed: Strapi restarts (a few seconds, Caddy holds requests with
`lb_try_duration`), the frontend is swapped with no downtime by
[`docker rollout`](https://github.com/wowu/docker-rollout) (waits for its
healthcheck), Caddy is recreated only if the `Caddyfile` changed. AzuraCast
is never touched, so the stream never cuts. The VPS never builds.

Rollback: `ssh` in, `cd ~/desordre-radio && ./deploy.sh <older-sha>`.

One-time setup:
- GitHub → *Settings → Secrets and variables → Actions*: variables
  `SITE_DOMAIN`, `CMS_DOMAIN`, `RADIO_DOMAIN`, `AZURACAST_STATION`; secrets `DEPLOY_HOST`,
  `DEPLOY_USER`, `DEPLOY_SSH_KEY` (private key of a key pair used only by
  CI), `DEPLOY_KNOWN_HOSTS` (`ssh-keyscan <host>`).
- VPS: a `deploy` user (in the `docker` group, no sudo, no password) owns
  everything below; `DEPLOY_USER=deploy`. Its `~/.ssh/authorized_keys` holds
  the CI public key, restricted to deploys:
  `command="cd ~/desordre-radio && ./deploy.sh ${SSH_ORIGINAL_COMMAND##* }",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ssh-ed25519 AAAA…`
- VPS: the repo cloned in `~/desordre-radio` (read-only deploy key if
  private) with its `.env`; `docker login ghcr.io` with a token that has
  `read:packages`; the rollout plugin in `~/.docker/cli-plugins/docker-rollout`.

## Documentation
- **[AGENTS.md](./AGENTS.md)**: architecture, decisions and gotchas.
- **[frontend/AGENTS.md](./frontend/AGENTS.md)**: TanStack Intent skill map.
