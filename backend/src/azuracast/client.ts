/**
 * Minimal AzuraCast API client for the Strapi ↔ AzuraCast sync.
 *
 * Configured by AZURACAST_API_URL (how Strapi reaches AzuraCast, e.g.
 * http://host.docker.internal:8080), AZURACAST_STATION (station short name)
 * and AZURACAST_API_KEY (AzuraCast → My Account → API Keys). Without all
 * three the sync is off and Strapi behaves as a plain CMS.
 */

import type { ScheduleItem } from './schedule';

export type AzuraPlaylist = { id: number; name: string; schedule_items?: Array<ScheduleItem> };

export type AzuraScheduleItem = {
  type: 'playlist' | 'streamer';
  name: string;
  start: string;
  end: string;
  is_now: boolean;
};

function config() {
  return {
    url: (process.env.AZURACAST_API_URL ?? '').replace(/\/+$/, ''),
    station: process.env.AZURACAST_STATION ?? '',
    key: process.env.AZURACAST_API_KEY ?? '',
  };
}

export function isEnabled(): boolean {
  const { url, station, key } = config();
  return Boolean(url && station && key);
}

/** `path` is under the station (`/api/station/<station>`). */
function request<T>(method: string, path: string, body?: unknown, timeoutMs = 5000): Promise<T | null> {
  return call<T>(method, `/api/station/${config().station}${path}`, body, timeoutMs);
}

async function call<T>(method: string, apiPath: string, body?: unknown, timeoutMs = 5000): Promise<T | null> {
  const { url, key } = config();
  const form = body instanceof FormData;
  const res = await fetch(`${url}${apiPath}`, {
    method,
    headers: {
      'X-API-Key': key,
      Accept: 'application/json',
      ...(body && !form ? { 'Content-Type': 'application/json' } : {}),
    },
    body: form ? body : body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`${method} ${apiPath.split('?')[0]} → HTTP ${res.status} ${text.slice(0, 200)}`);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : {}) as T;
}

export async function listPlaylists(): Promise<Array<AzuraPlaylist>> {
  return (await request<Array<AzuraPlaylist>>('GET', '/playlists')) ?? [];
}

/** The playlist, or null if it doesn't exist (deleted in AzuraCast). */
export function getPlaylist(id: number): Promise<AzuraPlaylist | null> {
  return request<AzuraPlaylist>('GET', `/playlist/${id}`);
}

/**
 * A new show playlist: sequential order, and at its scheduled time it
 * interrupts whatever is playing and plays a single track (the next one in
 * order). Its schedule comes from the show's slots in Strapi.
 */
export async function createPlaylist(name: string, schedule_items: Array<ScheduleItem>): Promise<AzuraPlaylist> {
  const playlist = await request<AzuraPlaylist>('POST', '/playlists', {
    name,
    type: 'default',
    source: 'songs',
    order: 'sequential',
    backend_options: ['interrupt', 'single_track'],
    is_enabled: true,
    schedule_items,
  });
  if (!playlist) throw new Error('POST /playlists → 404 (station not found?)');
  return playlist;
}

/** Partial update: fields left out keep their value; `schedule_items` is replaced as a whole. */
export async function updatePlaylist(
  id: number,
  patch: { name?: string; schedule_items?: Array<ScheduleItem> },
): Promise<void> {
  await request('PUT', `/playlist/${id}`, patch);
}

let timeZone: string | undefined;

/** The station's time zone (Profile → time zone), cached for the process. */
export async function getStationTimeZone(): Promise<string> {
  timeZone ??= (await request<{ timezone?: string }>('GET', ''))?.timezone || 'UTC';
  return timeZone;
}

export async function getSchedule(): Promise<Array<AzuraScheduleItem>> {
  return (await request<Array<AzuraScheduleItem>>('GET', '/schedule')) ?? [];
}

type NowPlayingSong = { title?: string; artist?: string; text?: string; art?: string };

/** The parts of AzuraCast's NowPlaying payload the admin dashboard shows. */
export type AzuraNowPlaying = {
  listeners?: { current?: number; unique?: number };
  live?: { is_live?: boolean; streamer_name?: string };
  now_playing?: { song?: NowPlayingSong; playlist?: string; elapsed?: number; duration?: number; played_at?: number } | null;
  playing_next?: { song?: NowPlayingSong; playlist?: string; played_at?: number } | null;
  is_online?: boolean;
};

export function getNowPlaying(): Promise<AzuraNowPlaying | null> {
  return call<AzuraNowPlaying>('GET', `/api/nowplaying/${config().station}`);
}

// ---- media files (airing audio, see media.ts) ---------------------------------------

export type AzuraMedia = {
  id: number;
  path: string;
  length?: number;
  uploaded_at?: number;
  playlists?: Array<{ id: number }>;
  title?: string | null;
  artist?: string | null;
  text?: string | null;
};

type FileListItem = { path: string; type: string; media?: AzuraMedia | null };

/**
 * One chunk of a Flow.js upload (what AzuraCast's own media manager sends) to
 * `directory/filename`. AzuraCast joins the chunks and processes the file when
 * the last one arrives. Returns true once the file is complete.
 */
export async function uploadChunk(chunk: {
  identifier: string;
  number: number;
  total: number;
  totalSize: number;
  directory: string;
  filename: string;
  data: Blob;
}): Promise<boolean> {
  const form = new FormData();
  form.set('flowIdentifier', chunk.identifier);
  form.set('flowChunkNumber', String(chunk.number));
  form.set('flowTotalChunks', String(chunk.total));
  form.set('flowTotalSize', String(chunk.totalSize));
  form.set('flowCurrentChunkSize', String(chunk.data.size));
  form.set('flowFilename', chunk.filename);
  form.set('currentDirectory', chunk.directory);
  form.set('file_data', chunk.data, chunk.filename);
  const last = chunk.number === chunk.total;
  // The last chunk waits for AzuraCast to join and analyse the whole file.
  const res = await request<{ success?: boolean; message?: string }>('POST', '/files/upload', form, last ? 600_000 : 60_000);
  if (!res) throw new Error('POST /files/upload → 404 (station not found?)');
  if (res.success === false) throw new Error(res.message || 'AzuraCast could not process the file');
  return last;
}

/** Media files directly in `directory`. */
export async function listDirectory(directory: string): Promise<Array<AzuraMedia>> {
  const items = await request<Array<FileListItem>>('GET', `/files/list?currentDirectory=${encodeURIComponent(directory)}&flushCache=true`);
  return (items ?? []).flatMap((i) => (i.type === 'media' && i.media ? [i.media] : []));
}

/** Media files assigned to a playlist. */
export async function playlistMedia(playlistId: number): Promise<Array<AzuraMedia>> {
  const items = await request<Array<FileListItem>>('GET', `/files/list?searchPhrase=${encodeURIComponent(`playlist:${playlistId}`)}&flushCache=true`);
  return (items ?? []).flatMap((i) => (i.type === 'media' && i.media ? [i.media] : []));
}

/** The media file, or null if it doesn't exist (deleted in AzuraCast). */
export function getMedia(id: number): Promise<AzuraMedia | null> {
  return request<AzuraMedia>('GET', `/file/${id}`);
}

/** Replace the playlists a file belongs to (and optionally its tags). */
export async function setMediaPlaylists(
  id: number,
  playlistIds: Array<number>,
  tags: { title?: string; artist?: string; text?: string } = {},
): Promise<void> {
  await request('PUT', `/file/${id}`, { playlists: playlistIds, ...tags });
}

/**
 * An unscheduled shuffle playlist: part of AzuraCast's general rotation,
 * mixed with the other rotation playlists by their weights (set in AzuraCast).
 */
export async function createRotationPlaylist(name: string): Promise<AzuraPlaylist> {
  const playlist = await request<AzuraPlaylist>('POST', '/playlists', {
    name,
    type: 'default',
    source: 'songs',
    order: 'shuffle',
    weight: 3,
    is_enabled: true,
  });
  if (!playlist) throw new Error('POST /playlists → 404 (station not found?)');
  return playlist;
}

export async function deleteMedia(id: number): Promise<void> {
  await request('DELETE', `/file/${id}`);
}

/**
 * The raw audio of a media file (AzuraCast `/file/<id>/play`), forwarding an
 * HTTP Range so players can seek. The caller streams the body.
 */
export function streamMedia(id: number, range: string | undefined, signal: AbortSignal): Promise<Response> {
  const { url, station, key } = config();
  return fetch(`${url}/api/station/${station}/file/${id}/play`, {
    headers: { 'X-API-Key': key, ...(range ? { Range: range } : {}) },
    signal,
  });
}

/** Set a media file's album art (now-playing `song.art`), as a one-chunk Flow upload. */
export async function setMediaArt(id: number, image: Blob, filename: string): Promise<void> {
  const form = new FormData();
  form.set('flowIdentifier', `art-${id}-${Date.now()}`);
  form.set('flowChunkNumber', '1');
  form.set('flowTotalChunks', '1');
  form.set('flowTotalSize', String(image.size));
  form.set('flowCurrentChunkSize', String(image.size));
  form.set('flowFilename', filename);
  form.set('file_data', image, filename);
  const res = await request<{ success?: boolean; message?: string }>('POST', `/art/${id}`, form, 60_000);
  if (!res) throw new Error(`POST /art/${id} → 404`);
  if (res.success === false) throw new Error(res.message || 'AzuraCast refused the image');
}
