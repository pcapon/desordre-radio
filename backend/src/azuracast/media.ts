/**
 * Airing audio: a pre-recorded airing's file lives only in AzuraCast; the
 * show's `schedule.dates[].media` keeps its media ID (schedule.ts).
 *
 * - Upload: the admin calendar (AiringCalendarInput) sends the file in chunks
 *   to `POST /azuracast/airing-audio` (admin auth). Each chunk is relayed as a
 *   Flow.js chunk to AzuraCast's `/files/upload` into `airings/`; after the
 *   last one the new media's ID goes back to the form, saved with the show.
 * - Playlist: a show's playlist plays one track per scheduled slot, the next
 *   in order. `syncShowMedia` makes it hold exactly the file of the airing on
 *   air or next (nothing if that airing has none), on show save and every
 *   5 min (cron), so the file switches once an airing ends. Shows that never
 *   used it keep their hand-managed playlist.
 * - Rediffusions: within REDIFF_WINDOW_MS after an airing ends, its file joins
 *   the REDIFF_PLAYLIST shuffle playlist (general rotation: plays when no show
 *   is scheduled). Removing a file from that playlist in AzuraCast sticks once
 *   that window is over.
 * - Cleanup (nightly): files in `airings/` that no airing points to and no
 *   playlist holds (replaced or abandoned uploads) are deleted from AzuraCast.
 * - Art: the queued file and each rediffusion get the airing's image (else
 *   the show cover) as AzuraCast album art, i.e. now-playing `song.art`.
 *   What was sent is remembered per media in Strapi's store, so it's only
 *   uploaded again when the image changes.
 * - Preview: the admin asks `GET /azuracast/airing-audio/:id/preview` for a
 *   signed, expiring URL (an <audio> element can't send the admin token), and
 *   `GET /azuracast/airing-audio/:id/stream` relays the file from AzuraCast
 *   with Range support.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { unlink } from 'node:fs/promises';
import type { Core } from '@strapi/strapi';
import * as azuracast from './client';
import { currentOrNextAiring, toCalendar, toInstants, type Airing, type AiringMedia, type Calendar } from './schedule';

const SHOW = 'api::show.show';
/** AzuraCast media folder holding every airing's file (managed from Strapi only). */
export const AIRINGS_DIR = 'airings';
const EXTENSIONS = ['mp3', 'ogg', 'oga', 'opus', 'flac', 'm4a', 'aac', 'wav'];
/** The admin sends 10 MB chunks; AzuraCast accepts 50 MB per request by default. */
const MAX_CHUNK_BYTES = 24 * 1024 * 1024;
const MAX_FILE_BYTES = 4 * 1024 * 1024 * 1024;
/** An upload not saved in a show for this long is an abandoned one. */
const ORPHAN_GRACE_S = 24 * 3600;
/** AzuraCast rotation playlist of past airings (created if missing; don't rename it). */
export const REDIFF_PLAYLIST = 'Rediffusions';
/** How long after its end an airing's file may still be added to the rediffusions. */
const REDIFF_WINDOW_MS = 24 * 3600 * 1000;

type ShowDoc = { documentId: string; title: string; azuracastPlaylistId?: number | null; schedule?: unknown };

const slug = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'audio';

// ---- upload route -------------------------------------------------------------------

type UploadedFile = { filepath: string; size: number };
type Ctx = {
  request: { body?: Record<string, unknown>; files?: Record<string, UploadedFile | Array<UploadedFile>> };
  status: number;
  body: unknown;
};

class BadRequest extends Error {}

function readChunkRequest(ctx: Ctx) {
  const body = ctx.request.body ?? {};
  const raw = ctx.request.files?.chunk;
  const file = Array.isArray(raw) ? raw[0] : raw;
  const identifier = String(body.identifier ?? '');
  const number = Number(body.index);
  const total = Number(body.chunks);
  const totalSize = Number(body.size);
  const name = String(body.name ?? '');
  const date = String(body.date ?? '');
  const ext = name.split('.').pop()?.toLowerCase() ?? '';

  if (!file) throw new BadRequest('no chunk received');
  if (!/^[\w-]{8,64}$/.test(identifier)) throw new BadRequest('invalid upload identifier');
  if (!Number.isInteger(total) || total < 1 || !Number.isInteger(number) || number < 1 || number > total)
    throw new BadRequest('invalid chunk number');
  if (!(totalSize > 0 && totalSize <= MAX_FILE_BYTES)) throw new BadRequest('the file is empty or larger than 4 GB');
  if (file.size > MAX_CHUNK_BYTES) throw new BadRequest('chunk too large');
  if (!EXTENSIONS.includes(ext)) throw new BadRequest(`unsupported file type (${EXTENSIONS.join(', ')})`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest('invalid airing date');

  const base = name.slice(0, -(ext.length + 1));
  // Unique per upload, readable in AzuraCast's media manager.
  const filename = `${date}_${identifier.slice(0, 8)}_${slug(base)}.${ext}`;
  return { file, identifier, number, total, totalSize, name, filename };
}

/** `POST /azuracast/airing-audio` (multipart: file `chunk` + identifier, index, chunks, size, name, date). */
export function airingAudioUpload(strapi: Core.Strapi) {
  return async (ctx: Ctx) => {
    if (!azuracast.isEnabled()) {
      ctx.status = 503;
      ctx.body = { error: { message: 'AzuraCast sync is off (AZURACAST_API_URL/STATION/API_KEY not set).' } };
      return;
    }
    let tempPath: string | undefined;
    try {
      const req = readChunkRequest(ctx);
      tempPath = req.file.filepath;
      const done = await azuracast.uploadChunk({
        identifier: req.identifier,
        number: req.number,
        total: req.total,
        totalSize: req.totalSize,
        directory: AIRINGS_DIR,
        filename: req.filename,
        data: await openAsBlob(req.file.filepath),
      });
      if (!done) {
        ctx.body = { done: false };
        return;
      }
      const path = `${AIRINGS_DIR}/${req.filename}`;
      const media = (await azuracast.listDirectory(AIRINGS_DIR)).find((m) => m.path === path);
      if (!media) throw new Error('the file was uploaded but AzuraCast did not register it (unsupported audio?)');
      const result: AiringMedia = { id: media.id, name: req.name, ...(media.length ? { duration: Math.round(media.length) } : {}) };
      strapi.log.info(`azuracast: airing audio uploaded: ${path} (media ${media.id})`);
      ctx.body = { done: true, media: result };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!(err instanceof BadRequest)) strapi.log.warn(`azuracast: airing audio upload failed: ${message}`);
      ctx.status = err instanceof BadRequest ? 400 : 502;
      ctx.body = { error: { message } };
    } finally {
      if (tempPath) await unlink(tempPath).catch(() => {});
    }
  };
}

// ---- playlist content ---------------------------------------------------------------

const hasAudio = (calendar: Calendar) => calendar.dates.some((a) => a.media);

/** "12 décembre 2026" (station-local date, no TZ conversion). */
const frenchDate = (date: string) =>
  new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));

/**
 * Tags shown by now-playing (live airing and rediffusions): "<Show> - Diffusion
 * du …". `text` must be sent too: AzuraCast derives the song ID (history,
 * now-playing `text`) from it, and only rebuilds it when it is empty, so
 * without it the file keeps the text of its upload (the file name).
 */
const airingTags = (showTitle: string, airing: Airing) => {
  const title = airing.title || `Diffusion du ${frenchDate(airing.date)}`;
  return { artist: showTitle, title, text: `${showTitle} - ${title}` };
};

const sameTags = (media: azuracast.AzuraMedia, tags: ReturnType<typeof airingTags>) =>
  media.title === tags.title && media.artist === tags.artist && media.text === tags.text;

/**
 * Make the show's playlist hold only the audio of its current-or-next airing.
 * Left alone if the show never used airing audio (no file on any date, none
 * of our files in the playlist).
 */
export async function syncShowMedia(strapi: Core.Strapi, show: ShowDoc): Promise<void> {
  const playlistId = show.azuracastPlaylistId;
  if (playlistId == null) return;
  const calendar = toCalendar(show.schedule);
  const inPlaylist = await azuracast.playlistMedia(playlistId);
  const ours = (m: azuracast.AzuraMedia) => m.path.startsWith(`${AIRINGS_DIR}/`);
  if (!hasAudio(calendar) && !inPlaylist.some(ours)) return;

  const timeZone = await azuracast.getStationTimeZone();
  const next = currentOrNextAiring(calendar, new Date(), timeZone);
  const wanted = next?.media?.id;
  const otherPlaylists = (m: azuracast.AzuraMedia) => (m.playlists ?? []).map((p) => p.id).filter((id) => id !== playlistId);

  for (const media of inPlaylist) {
    if (media.id === wanted) continue;
    await azuracast.setMediaPlaylists(media.id, otherPlaylists(media));
    strapi.log.info(`azuracast: "${media.path}" removed from the playlist of "${show.title}"`);
  }
  if (!next || wanted == null) return;

  const tags = airingTags(show.title, next);
  const queued = inPlaylist.find((m) => m.id === wanted);
  if (queued) {
    // Already queued: follow a title or image edited since (shown by now-playing).
    if (!sameTags(queued, tags)) {
      await azuracast.setMediaPlaylists(queued.id, [...otherPlaylists(queued), playlistId], tags);
      strapi.log.info(`azuracast: "${queued.path}" retagged "${tags.text}"`);
    }
    await syncMediaArt(strapi, queued.id, show, next);
    return;
  }

  const media = await azuracast.getMedia(wanted);
  if (!media) {
    strapi.log.warn(`azuracast: the audio of the next airing of "${show.title}" (media ${wanted}) is gone from AzuraCast; upload it again`);
    return;
  }
  await azuracast.setMediaPlaylists(media.id, [...otherPlaylists(media), playlistId], tags);
  strapi.log.info(`azuracast: "${media.path}" queued in the playlist of "${show.title}"`);
  await syncMediaArt(strapi, media.id, show, next);
}

// ---- album art ----------------------------------------------------------------------

type UploadFile = { id: number; url: string; name?: string; formats?: Record<string, { url: string }> | null };

const artStore = (strapi: Core.Strapi) => strapi.store({ type: 'plugin', name: 'azuracast' });

async function showCoverId(strapi: Core.Strapi, documentId: string): Promise<number | undefined> {
  if (!documentId) return undefined;
  const row = (await strapi.db.query(SHOW).findOne({ where: { documentId, publishedAt: null }, populate: ['cover'] })) as {
    cover?: { id: number } | null;
  } | null;
  return row?.cover?.id;
}

/** The image file (a mid-size format when there is one) as a Blob. */
async function readImage(strapi: Core.Strapi, file: UploadFile): Promise<{ blob: Blob; filename: string }> {
  const url = file.formats?.medium?.url ?? file.formats?.small?.url ?? file.url;
  const filename = url.split('/').pop()?.split('?')[0] || `art-${file.id}.jpg`;
  if (/^https?:\/\//.test(url)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} → ${res.status}`);
    return { blob: await res.blob(), filename };
  }
  return { blob: await openAsBlob(join(strapi.dirs.static.public, url)), filename };
}

/**
 * Give an AzuraCast media the airing's image, else the show cover, as album
 * art. Skipped when that image was already sent; never throws (art is cosmetic).
 */
async function syncMediaArt(strapi: Core.Strapi, mediaId: number, show: ShowDoc, airing: Airing): Promise<void> {
  try {
    const fileId = airing.image?.id ?? (await showCoverId(strapi, show.documentId));
    if (!fileId) return;
    const store = artStore(strapi);
    const sent = ((await store.get({ key: 'mediaArt' })) ?? {}) as Record<string, number>;
    if (sent[mediaId] === fileId) return;
    const file = (await strapi.db.query('plugin::upload.file').findOne({ where: { id: fileId } })) as UploadFile | null;
    if (!file) return;
    const { blob, filename } = await readImage(strapi, file);
    await azuracast.setMediaArt(mediaId, blob, filename);
    await store.set({ key: 'mediaArt', value: { ...sent, [mediaId]: fileId } });
    strapi.log.info(`azuracast: media ${mediaId} art set to "${file.name ?? filename}"`);
  } catch (err) {
    strapi.log.warn(`azuracast: could not set the art of media ${mediaId}: ${err}`);
  }
}

function allShows(strapi: Core.Strapi): Promise<Array<ShowDoc>> {
  // The draft is what AzuraCast follows (saving a draft already syncs).
  return strapi.documents(SHOW).findMany({ status: 'draft', limit: 1000 }) as Promise<Array<ShowDoc>>;
}

/** The rediffusions rotation playlist, created on first need. */
async function rediffPlaylist(strapi: Core.Strapi): Promise<number> {
  const found = (await azuracast.listPlaylists()).find((p) => p.name.trim().toLowerCase() === REDIFF_PLAYLIST.toLowerCase());
  if (found) return found.id;
  const created = await azuracast.createRotationPlaylist(REDIFF_PLAYLIST);
  strapi.log.info(`azuracast: created the "${REDIFF_PLAYLIST}" rotation playlist (${created.id})`);
  return created.id;
}

/** Files of airings that ended within REDIFF_WINDOW_MS join the rediffusions. */
async function addRediffs(strapi: Core.Strapi, shows: Array<ShowDoc>): Promise<void> {
  const timeZone = await azuracast.getStationTimeZone();
  const now = Date.now();
  const ended = shows.flatMap((show) =>
    toCalendar(show.schedule).dates.flatMap((a) => {
      if (!a.media) return [];
      const end = new Date(toInstants(a, timeZone).end).getTime();
      return end <= now && end > now - REDIFF_WINDOW_MS ? [{ show, airing: a, id: a.media.id }] : [];
    }),
  );
  if (ended.length === 0) return;

  const playlistId = await rediffPlaylist(strapi);
  const added = new Set((await azuracast.playlistMedia(playlistId)).map((m) => m.id));
  for (const { show, airing, id } of ended) {
    if (added.has(id)) {
      await syncMediaArt(strapi, id, show, airing);
      continue;
    }
    const media = await azuracast.getMedia(id);
    if (!media) continue;
    await azuracast.setMediaPlaylists(
      media.id,
      [...(media.playlists ?? []).map((p) => p.id), playlistId],
      airingTags(show.title, airing),
    );
    added.add(id);
    strapi.log.info(`azuracast: "${media.path}" added to "${REDIFF_PLAYLIST}"`);
    await syncMediaArt(strapi, media.id, show, airing);
  }
}

/**
 * Cron (every 5 min): switch each playlist to its next airing's file once an
 * airing ends, and move the files of ended airings into the rediffusions.
 */
export async function syncAllShowsMedia(strapi: Core.Strapi): Promise<void> {
  if (!azuracast.isEnabled()) return;
  const shows = await allShows(strapi);
  for (const show of shows) {
    try {
      await syncShowMedia(strapi, show);
    } catch (err) {
      strapi.log.warn(`azuracast: could not sync the airing audio of "${show.title}": ${err}`);
    }
  }
  try {
    await addRediffs(strapi, shows);
  } catch (err) {
    strapi.log.warn(`azuracast: could not update "${REDIFF_PLAYLIST}": ${err}`);
  }
}

// ---- cleanup ------------------------------------------------------------------------

/**
 * Nightly: delete files in `airings/` that no airing (past or upcoming) points
 * to and no playlist holds: replaced or abandoned uploads. Aired files stay
 * (rediffusions); remove one by hand in AzuraCast if needed.
 */
export async function cleanupAiringMedia(strapi: Core.Strapi): Promise<void> {
  if (!azuracast.isEnabled()) return;
  const used = new Set<number>();
  for (const show of await allShows(strapi)) {
    for (const a of toCalendar(show.schedule).dates) if (a.media) used.add(a.media.id);
  }
  const cutoff = Date.now() / 1000 - ORPHAN_GRACE_S;
  for (const media of await azuracast.listDirectory(AIRINGS_DIR)) {
    if (used.has(media.id) || media.playlists?.length || (media.uploaded_at ?? 0) > cutoff) continue;
    await azuracast.deleteMedia(media.id);
    strapi.log.info(`azuracast: deleted unused airing audio "${media.path}"`);
    const sent = ((await artStore(strapi).get({ key: 'mediaArt' })) ?? {}) as Record<string, number>;
    if (media.id in sent) {
      delete sent[media.id];
      await artStore(strapi).set({ key: 'mediaArt', value: sent });
    }
  }
}

// ---- preview ------------------------------------------------------------------------

/** How long a preview link stays valid (covers listening and seeking). */
const PREVIEW_TTL_S = 6 * 3600;

const previewSecret = () => process.env.ADMIN_JWT_SECRET || process.env.APP_KEYS || '';
const sign = (id: number, exp: number) =>
  createHmac('sha256', previewSecret()).update(`airing-audio:${id}:${exp}`).digest('hex');

type RouteCtx = {
  params: Record<string, string>;
  query: Record<string, string | undefined>;
  get: (header: string) => string;
  set: (header: string, value: string) => void;
  req: { on: (event: 'close', cb: () => void) => void };
  status: number;
  body: unknown;
};

/** `GET /azuracast/airing-audio/:id/preview` (admin): a signed stream URL. */
export function airingAudioPreview() {
  return async (ctx: RouteCtx) => {
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id) || id <= 0 || !previewSecret()) {
      ctx.status = 400;
      ctx.body = { error: { message: 'invalid media ID' } };
      return;
    }
    const exp = Math.floor(Date.now() / 1000) + PREVIEW_TTL_S;
    ctx.body = { url: `/azuracast/airing-audio/${id}/stream?exp=${exp}&sig=${sign(id, exp)}` };
  };
}

/** `GET /azuracast/airing-audio/:id/stream?exp&sig` (no session, signed): the audio. */
export function airingAudioStream(strapi: Core.Strapi) {
  return async (ctx: RouteCtx) => {
    const id = Number(ctx.params.id);
    const exp = Number(ctx.query.exp);
    const sig = Buffer.from(String(ctx.query.sig ?? ''), 'hex');
    const expected = Buffer.from(sign(id, exp), 'hex');
    const valid =
      Number.isInteger(id) && exp > Date.now() / 1000 && sig.length === expected.length && timingSafeEqual(sig, expected);
    if (!valid || !azuracast.isEnabled()) {
      ctx.status = 403;
      ctx.body = { error: { message: 'invalid or expired preview link' } };
      return;
    }

    // Stop pulling from AzuraCast when the player goes away (seek, close).
    const abort = new AbortController();
    ctx.req.on('close', () => abort.abort());
    try {
      const res = await azuracast.streamMedia(id, ctx.get('Range') || undefined, abort.signal);
      ctx.status = res.status;
      if (!res.ok || !res.body) {
        ctx.body = { error: { message: `AzuraCast answered ${res.status}` } };
        return;
      }
      for (const header of ['Content-Type', 'Content-Length', 'Content-Range', 'Last-Modified', 'ETag']) {
        const value = res.headers.get(header);
        if (value) ctx.set(header, value);
      }
      ctx.set('Accept-Ranges', 'bytes');
      ctx.set('Cache-Control', 'private, max-age=3600');
      ctx.body = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]);
    } catch (err) {
      if (abort.signal.aborted) return;
      strapi.log.warn(`azuracast: airing audio preview failed: ${err}`);
      ctx.status = 502;
      ctx.body = { error: { message: 'AzuraCast unreachable' } };
    }
  };
}
