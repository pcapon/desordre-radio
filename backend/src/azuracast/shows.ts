/**
 * Show ↔ AzuraCast playlist sync. Strapi owns the link and the schedule:
 * - a show saved without `azuracastPlaylistId` gets a new playlist named after
 *   its title; saved with an ID, it links that playlist and renames it;
 * - `azuracastPlaylist` always mirrors the title. It is the key the frontend
 *   and the draft-replay cron match against now-playing and the schedule,
 *   which only expose names;
 * - the show's `schedule` (dates picked on the admin calendar, see
 *   schedule.ts) is written as the playlist's `schedule_items` (replacing
 *   them, from yesterday on), and as `airings` (ISO instants) on the show for
 *   the site's "next airing";
 * - the playlist's content follows the airings' audio (media.ts).
 * Playlists are never deleted from here (they hold the media).
 */
import type { Core } from '@strapi/strapi';
import { errors } from '@strapi/utils';
import * as azuracast from './client';
import { syncShowMedia } from './media';
import {
  addDays,
  addMonths,
  datesFrom,
  fromScheduleItems,
  sameItems,
  toCalendar,
  toInstants,
  toScheduleItems,
  validateCalendar,
  type Calendar,
  type ScheduleItem,
} from './schedule';

const SHOW = 'api::show.show';
/** How far ahead a hand-made AzuraCast schedule is imported as dates. */
const IMPORT_MONTHS = 3;

type ShowDoc = {
  documentId: string;
  title: string;
  azuracastPlaylist?: string | null;
  azuracastPlaylistId?: number | null;
  schedule?: unknown;
};

type Link = {
  azuracastPlaylist: string;
  azuracastPlaylistId: number | null;
  airings?: Array<{ start: string; end: string; local: { date: string; start: string; end: string } }>;
};

// ---- helpers ------------------------------------------------------------------

const today = () => new Date().toISOString().slice(0, 10);

/** Throws a Strapi admin error listing the problems, if any. */
function assertValid(calendar: Calendar) {
  const problems = validateCalendar(calendar);
  if (problems.length) throw new errors.ApplicationError(`Air dates: ${problems.join(' · ')}`);
}

/** AzuraCast items + site instants for the airings from yesterday on. */
async function computeSchedule(calendar: Calendar) {
  const airings = datesFrom(calendar, addDays(today(), -1));
  const timeZone = await azuracast.getStationTimeZone();
  return { items: toScheduleItems(airings), airings: airings.map((a) => toInstants(a, timeZone)) };
}

/** A hand-made AzuraCast schedule as dates for the next IMPORT_MONTHS. */
const importItems = (items: Array<ScheduleItem>) => fromScheduleItems(items, today(), addMonths(today(), IMPORT_MONTHS));

/** Write the link on every row (draft + published) of a show, bypassing the middleware. */
function writeLink(strapi: Core.Strapi, documentId: string, link: Link) {
  return strapi.db.query(SHOW).updateMany({ where: { documentId }, data: link });
}

function findDraft(strapi: Core.Strapi, documentId: string): Promise<ShowDoc | null> {
  return strapi.documents(SHOW).findOne({
    documentId,
    status: 'draft',
  }) as Promise<ShowDoc | null>;
}

const azuraError = (err: unknown) =>
  err instanceof errors.ApplicationError
    ? err
    : new errors.ApplicationError(`AzuraCast: ${err instanceof Error ? err.message : err}. The show was not saved.`);

// ---- save hook ------------------------------------------------------------------

/** Document Service middleware: sync playlist + schedule on every show create/update. */
export function showSyncMiddleware(strapi: Core.Strapi) {
  return async (ctx: { uid: string; action: string; params: unknown }, next: () => Promise<unknown>) => {
    if (ctx.uid !== SHOW || (ctx.action !== 'create' && ctx.action !== 'update')) return next();
    if (!azuracast.isEnabled()) return next();

    const params = ctx.params as { documentId?: string; data?: Record<string, unknown> };
    const data = params.data ?? {};
    const current = params.documentId ? await findDraft(strapi, params.documentId) : null;

    const title = String(data.title ?? current?.title ?? '').trim();
    if (!title) return next();
    const rawId = 'azuracastPlaylistId' in data ? data.azuracastPlaylistId : current?.azuracastPlaylistId;
    const wantedId = rawId == null || rawId === '' ? null : Number(rawId);

    let calendar = toCalendar('schedule' in data ? data.schedule : current?.schedule);
    let imported = false;

    let link: Link;
    try {
      const playlist = wantedId == null ? null : await azuracast.getPlaylist(wantedId);
      if (wantedId != null && !playlist) throw new Error(`no playlist with ID ${wantedId} in AzuraCast`);

      // Linking an existing playlist to a show without dates: adopt its schedule instead of wiping it.
      const linking = playlist && playlist.id !== current?.azuracastPlaylistId;
      if (linking && calendar.dates.length === 0 && playlist.schedule_items?.length) {
        calendar = importItems(playlist.schedule_items);
        imported = true;
      }
      assertValid(calendar);

      const { items, airings } = await computeSchedule(calendar);
      let id: number;
      if (playlist) {
        const patch: { name?: string; schedule_items?: Array<ScheduleItem> } = {};
        if (playlist.name !== title) patch.name = title;
        if (!sameItems(playlist.schedule_items ?? [], items)) patch.schedule_items = items;
        if (Object.keys(patch).length) await azuracast.updatePlaylist(playlist.id, patch);
        id = playlist.id;
      } else {
        id = (await azuracast.createPlaylist(title, items)).id;
      }
      await syncShowMedia(strapi, { documentId: params.documentId ?? '', title, azuracastPlaylistId: id, schedule: calendar });
      link = { azuracastPlaylist: title, azuracastPlaylistId: id, airings };
    } catch (err) {
      throw azuraError(err);
    }

    // Stored normalized (sorted dates, "HH:MM" times).
    const schedule = imported || 'schedule' in data ? { schedule: calendar } : {};
    params.data = { ...data, ...schedule, ...link };
    const result = (await next()) as { documentId?: string } | null;
    const documentId = params.documentId ?? result?.documentId;
    if (documentId) await writeLink(strapi, documentId, link);
    return result;
  };
}

// ---- background jobs --------------------------------------------------------------

function allShows(strapi: Core.Strapi): Promise<Array<ShowDoc>> {
  return strapi.documents(SHOW).findMany({
    status: 'draft',
    limit: 1000,
  }) as Promise<Array<ShowDoc>>;
}

/** Push the computed schedule of a linked show (if it changed) and refresh its `airings`. */
async function pushSchedule(strapi: Core.Strapi, show: ShowDoc, playlist: azuracast.AzuraPlaylist) {
  const calendar = toCalendar(show.schedule);
  if (validateCalendar(calendar).length) {
    strapi.log.warn(`azuracast: air dates of "${show.title}" are invalid; open and save the show to see why`);
    return;
  }
  const { items, airings } = await computeSchedule(calendar);
  if (!sameItems(playlist.schedule_items ?? [], items)) {
    await azuracast.updatePlaylist(playlist.id, { schedule_items: items });
    strapi.log.info(`azuracast: schedule of "${show.title}" updated (${items.length} airings)`);
  }
  await writeLink(strapi, show.documentId, {
    azuracastPlaylist: show.title.trim(),
    azuracastPlaylistId: playlist.id,
    airings,
  });
}

/**
 * Once at boot: link shows that have no playlist yet (by existing playlist
 * name, else create one), rename drifted playlists back, unlink deleted ones,
 * import hand-made AzuraCast schedules into shows that have no dates, and
 * push every show's schedule.
 */
export async function reconcileShows(strapi: Core.Strapi): Promise<void> {
  if (!azuracast.isEnabled()) {
    strapi.log.info('azuracast: sync disabled (AZURACAST_API_URL/STATION/API_KEY not set)');
    return;
  }

  let playlists: Array<azuracast.AzuraPlaylist> | undefined;

  for (const show of await allShows(strapi)) {
    const title = show.title.trim();
    try {
      let playlist: azuracast.AzuraPlaylist | null = null;

      if (show.azuracastPlaylistId != null) {
        playlist = await azuracast.getPlaylist(show.azuracastPlaylistId);
        if (!playlist) {
          strapi.log.warn(
            `azuracast: playlist ${show.azuracastPlaylistId} of show "${title}" was deleted; unlinked (saving the show creates a new one)`,
          );
          await writeLink(strapi, show.documentId, { azuracastPlaylist: title, azuracastPlaylistId: null, airings: [] });
          continue;
        }
      } else {
        playlists ??= await azuracast.listPlaylists();
        const wanted = (show.azuracastPlaylist || title).toLowerCase();
        const match = playlists.find((p) => p.name.trim().toLowerCase() === wanted);
        playlist = match
          ? await azuracast.getPlaylist(match.id)
          : await azuracast.createPlaylist(title, []);
        strapi.log.info(`azuracast: show "${title}" ${match ? 'linked to' : 'created'} playlist ${playlist?.id}`);
      }
      if (!playlist) continue;

      if (playlist.name !== title) {
        await azuracast.updatePlaylist(playlist.id, { name: title });
        strapi.log.info(`azuracast: renamed playlist "${playlist.name}" → "${title}"`);
      }

      if (toCalendar(show.schedule).dates.length === 0 && playlist.schedule_items?.length) {
        // Saved through the Document Service so the middleware converts and pushes it.
        await writeLink(strapi, show.documentId, { azuracastPlaylist: title, azuracastPlaylistId: playlist.id });
        await strapi.documents(SHOW).update({
          documentId: show.documentId,
          data: { schedule: importItems(playlist.schedule_items) } as never,
        });
        strapi.log.info(
          `azuracast: imported the AzuraCast schedule of "${title}" into its air dates (draft: publish the show to show it on the site)`,
        );
        continue;
      }

      await pushSchedule(strapi, show, playlist);
    } catch (err) {
      strapi.log.warn(`azuracast: could not sync show "${title}": ${err}`);
    }
  }
}

/** Daily: drop past airings from AzuraCast and from `airings`. */
export async function refreshSchedules(strapi: Core.Strapi): Promise<void> {
  if (!azuracast.isEnabled()) return;
  for (const show of await allShows(strapi)) {
    if (show.azuracastPlaylistId == null) continue;
    try {
      const playlist = await azuracast.getPlaylist(show.azuracastPlaylistId);
      if (playlist) await pushSchedule(strapi, show, playlist);
    } catch (err) {
      strapi.log.warn(`azuracast: could not refresh the schedule of "${show.title}": ${err}`);
    }
  }
}
