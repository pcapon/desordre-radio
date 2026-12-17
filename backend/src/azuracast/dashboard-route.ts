/**
 * Admin home dashboard data (widgets in src/admin/components/dashboard/):
 * `GET /azuracast/dashboard` and `GET /azuracast/now-playing`, admin routes
 * added in bootstrap (src/index.ts). Computed here so the AzuraCast key stays
 * server-side (AzuraCast's CORS only allows the site anyway).
 *
 * Shows are read from their *draft* rows: saving a draft already changes
 * AzuraCast. Each AzuraCast call may fail on its own; the Strapi-only
 * sections are returned regardless.
 */
import type { Core } from '@strapi/strapi';
import * as azuracast from './client';
import { addDays, toCalendar, toInstants, type Airing } from './schedule';
import { REDIFF_PLAYLIST } from './media';
import {
  localParts,
  missingAudio,
  recentAirings,
  runningOut,
  scheduleGaps,
  slotsBetween,
  usesAudio,
  type ReplayRef,
  type Slot,
} from './dashboard';

const SHOW = 'api::show.show';
const REPLAY = 'api::replay.replay';
const WEEK_DAYS = 7;
const RECENT_DAYS = 7;
const RUNNING_OUT_DAYS = 14;
const GAP_MIN_MINUTES = 60;

type Ctx = { status: number; body: unknown };
type ShowRow = {
  documentId: string;
  title: string;
  schedule?: unknown;
  azuracastPlaylist?: string | null;
  azuracastPlaylistId?: number | null;
};

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The station's time zone, else the container's (AzuraCast off or down). */
async function timeZoneOrFallback(): Promise<{ timeZone: string; error?: string }> {
  const fallback = process.env.TZ || 'Europe/Paris';
  if (!azuracast.isEnabled()) return { timeZone: fallback };
  try {
    return { timeZone: await azuracast.getStationTimeZone() };
  } catch (err) {
    return { timeZone: fallback, error: message(err) };
  }
}

/** Midnight (station time) of a local date, as an instant. */
const midnight = (date: string, timeZone: string) => toInstants({ date, start: '00:00', end: '00:00' }, timeZone).start;

/** A slot as the admin shows it: local date/times from the airing, never its audio details. */
const view = (s: Slot) => ({
  showId: s.showId,
  show: s.show,
  date: s.airing.date,
  start: s.airing.start,
  end: s.airing.end,
  title: s.airing.title ?? null,
  hasAudio: Boolean(s.airing.media),
  startAt: s.startAt,
  endAt: s.endAt,
});

async function readReplays(strapi: Core.Strapi) {
  const drafts = (await strapi.documents(REPLAY).findMany({
    status: 'draft',
    fields: ['title', 'airedAt', 'soundcloudUrl'],
    populate: { show: { fields: ['title'] } },
    sort: 'airedAt:desc',
  })) as unknown as Array<{
    documentId: string;
    title: string;
    airedAt: string | null;
    soundcloudUrl: string | null;
    show?: { documentId: string; title: string } | null;
  }>;
  const published = new Set(
    (await strapi.documents(REPLAY).findMany({ status: 'published', fields: ['documentId'] })).map((r) => r.documentId),
  );
  return drafts.map((r) => ({ ...r, published: published.has(r.documentId) }));
}

/** Health of the Strapi ↔ AzuraCast link, plus the rediffusion file IDs (null if unknown). */
async function azuracastHealth(shows: Array<ShowRow>) {
  const unlinked = shows.filter((s) => s.azuracastPlaylistId == null).map((s) => ({ showId: s.documentId, show: s.title }));
  if (!azuracast.isEnabled()) {
    return { health: { enabled: false, reachable: false, latencyMs: null, unlinked, missingPlaylists: [], drifted: [], rediffusions: null, error: null }, rediffusions: null };
  }
  const started = Date.now();
  try {
    const playlists = await azuracast.listPlaylists();
    const latencyMs = Date.now() - started;
    const byId = new Map(playlists.map((p) => [p.id, p]));
    const linked = shows.filter((s) => s.azuracastPlaylistId != null);
    const missingPlaylists = linked
      .filter((s) => !byId.has(s.azuracastPlaylistId))
      .map((s) => ({ showId: s.documentId, show: s.title, playlistId: s.azuracastPlaylistId }));
    const drifted = linked
      .filter((s) => byId.has(s.azuracastPlaylistId) && byId.get(s.azuracastPlaylistId).name !== s.title)
      .map((s) => ({ showId: s.documentId, show: s.title, playlist: byId.get(s.azuracastPlaylistId).name }));
    const rediff = playlists.find((p) => p.name.trim().toLowerCase() === REDIFF_PLAYLIST.toLowerCase()); // as media.ts
    let rediffusions: Set<number> | null = rediff ? null : new Set();
    let error: string | null = null;
    if (rediff) {
      try {
        rediffusions = new Set((await azuracast.playlistMedia(rediff.id)).map((m) => m.id));
      } catch (err) {
        error = `${REDIFF_PLAYLIST}: ${message(err)}`;
      }
    }
    return {
      health: { enabled: true, reachable: true, latencyMs, unlinked, missingPlaylists, drifted, rediffusions: Boolean(rediff), error },
      rediffusions,
    };
  } catch (err) {
    return {
      health: { enabled: true, reachable: false, latencyMs: null, unlinked, missingPlaylists: [], drifted: [], rediffusions: null, error: message(err) },
      rediffusions: null,
    };
  }
}

/** Every show (draft rows) and its airings as slots, in the station's time zone. */
async function loadShows(strapi: Core.Strapi) {
  const now = new Date().toISOString();
  const { timeZone, error: tzError } = await timeZoneOrFallback();
  const today = localParts(now, timeZone).date;

  const shows = (await strapi.documents(SHOW).findMany({
    status: 'draft',
    fields: ['title', 'schedule', 'azuracastPlaylist', 'azuracastPlaylistId'],
    sort: 'title:asc',
    limit: 1000,
  })) as unknown as Array<ShowRow>;
  const calendars = shows.map((s) => ({ show: s, dates: toCalendar(s.schedule).dates }));
  const slots: Array<Slot> = calendars.flatMap(({ show, dates }) =>
    dates.map((airing: Airing) => {
      const { start, end } = toInstants(airing, timeZone);
      return { showId: show.documentId, show: show.title, airing, startAt: start, endAt: end };
    }),
  );
  const audioShows = new Set(calendars.filter((c) => usesAudio(c.dates)).map((c) => c.show.documentId));
  return { now, timeZone, tzError, today, shows, calendars, slots, audioShows };
}

export async function dashboardData(strapi: Core.Strapi) {
  const { now, timeZone, tzError, today, shows, calendars, slots, audioShows } = await loadShows(strapi);

  const weekFrom = midnight(today, timeZone);
  const weekTo = midnight(addDays(today, WEEK_DAYS), timeZone);
  const [{ health, rediffusions }, replays] = await Promise.all([azuracastHealth(shows), readReplays(strapi)]);
  if (tzError && !health.error) health.error = tzError;

  const replayRefs: Array<ReplayRef> = replays.map((r) => ({
    documentId: r.documentId,
    showId: r.show?.documentId ?? null,
    airedAt: r.airedAt,
    published: r.published,
  }));

  return {
    now,
    today,
    timeZone,
    week: { from: today, days: WEEK_DAYS, airings: slotsBetween(slots, weekFrom, weekTo).map(view) },
    gaps: scheduleGaps(slots, now, weekTo, GAP_MIN_MINUTES).map((g) => ({
      ...g,
      from: localParts(g.startAt, timeZone),
      to: localParts(g.endAt, timeZone),
      minutes: Math.round((new Date(g.endAt).getTime() - new Date(g.startAt).getTime()) / 60_000),
    })),
    runningOut: runningOut(
      calendars.map(({ show, dates }) => ({ showId: show.documentId, show: show.title, dates })),
      today,
      RUNNING_OUT_DAYS,
    ),
    missingAudio: missingAudio(slots, audioShows, now, weekTo).map(view),
    replaysToFinish: replays
      .filter((r) => !r.published || !r.soundcloudUrl)
      .map((r) => ({
        documentId: r.documentId,
        title: r.title,
        airedAt: r.airedAt,
        show: r.show?.title ?? null,
        published: r.published,
        hasSoundcloud: Boolean(r.soundcloudUrl),
      })),
    recent: recentAirings(slots, replayRefs, rediffusions, now, RECENT_DAYS).map((r) => ({
      ...view(r.slot),
      usesAudio: audioShows.has(r.slot.showId),
      inRediffusions: r.inRediffusions,
      replay: r.replay,
    })),
    health,
  };
}

/** `GET /azuracast/dashboard` (admin). */
export function dashboardRoute(strapi: Core.Strapi) {
  return async (ctx: Ctx) => {
    try {
      ctx.body = await dashboardData(strapi);
    } catch (err) {
      strapi.log.warn(`azuracast: dashboard failed: ${message(err)}`);
      ctx.status = 500;
      ctx.body = { error: { message: message(err) } };
    }
  };
}

const songText = (song?: { title?: string; artist?: string; text?: string }) =>
  song ? song.text || [song.artist, song.title].filter(Boolean).join(' - ') : null;

/** `GET /azuracast/now-playing` (admin): what's on air, with the matching Strapi show. */
export function nowPlayingRoute(strapi: Core.Strapi) {
  return async (ctx: Ctx) => {
    if (!azuracast.isEnabled()) {
      ctx.body = { enabled: false };
      return;
    }
    try {
      const np = await azuracast.getNowPlaying();
      if (!np) throw new Error(`station "${process.env.AZURACAST_STATION}" not found`);
      const playlist = np.now_playing?.playlist ?? null;
      const key = playlist?.trim().toLowerCase();
      const show = key
        ? ((await strapi.documents(SHOW).findFirst({
            status: 'draft',
            fields: ['title'],
            filters: { azuracastPlaylist: { $eqi: key } },
          })) as { documentId: string; title: string } | null)
        : null;
      ctx.body = {
        enabled: true,
        online: np.is_online ?? null,
        song: songText(np.now_playing?.song),
        art: np.now_playing?.song?.art ?? null,
        playlist,
        elapsed: np.now_playing?.elapsed ?? null,
        duration: np.now_playing?.duration ?? null,
        live: np.live?.is_live ? (np.live.streamer_name || 'Live') : null,
        listeners: np.listeners?.current ?? null,
        next: np.playing_next ? { song: songText(np.playing_next.song), playlist: np.playing_next.playlist ?? null } : null,
        show: show ? { documentId: show.documentId, title: show.title } : null,
      };
    } catch (err) {
      ctx.status = 502;
      ctx.body = { error: { message: message(err) } };
    }
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CALENDAR_DAYS = 62;

/**
 * `GET /azuracast/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD` (admin, station-local
 * days, `to` excluded): every airing overlapping those days, for the
 * full-page calendar (src/admin/pages/CalendarPage.tsx).
 */
export function calendarRoute(strapi: Core.Strapi) {
  return async (ctx: Ctx & { query: Record<string, unknown> }) => {
    const from = String(ctx.query.from ?? '');
    const to = String(ctx.query.to ?? '');
    const days = (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000;
    if (!DATE.test(from) || !DATE.test(to) || !(days > 0 && days <= MAX_CALENDAR_DAYS)) {
      ctx.status = 400;
      ctx.body = { error: { message: `from/to must be YYYY-MM-DD dates, 1 to ${MAX_CALENDAR_DAYS} days apart` } };
      return;
    }
    try {
      const { now, timeZone, today, slots, audioShows } = await loadShows(strapi);
      ctx.body = {
        now,
        today,
        timeZone,
        airings: slotsBetween(slots, midnight(from, timeZone), midnight(to, timeZone)).map((s) => ({
          ...view(s),
          usesAudio: audioShows.has(s.showId),
        })),
      };
    } catch (err) {
      strapi.log.warn(`azuracast: calendar failed: ${message(err)}`);
      ctx.status = 500;
      ctx.body = { error: { message: message(err) } };
    }
  };
}
