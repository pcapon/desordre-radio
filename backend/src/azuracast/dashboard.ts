/**
 * Admin home dashboard: pure helpers (no Strapi, no I/O, no runtime import,
 * so `npm test` runs them as-is). The route in dashboard-route.ts reads the
 * shows, replays and AzuraCast, turns each air date into a `Slot` with its
 * real instants (`toInstants`) and calls these.
 */
import type { Airing } from './schedule';

/** One airing of one show, with its instants (ISO, UTC). */
export type Slot = {
  showId: string;
  show: string;
  airing: Airing;
  startAt: string;
  endAt: string;
};

export type Span = { startAt: string; endAt: string };

const ms = (iso: string) => new Date(iso).getTime();

/** Slots overlapping [from, to), by start. */
export function slotsBetween(slots: Array<Slot>, from: string, to: string): Array<Slot> {
  const a = ms(from);
  const b = ms(to);
  return slots.filter((s) => ms(s.endAt) > a && ms(s.startAt) < b).sort((x, y) => ms(x.startAt) - ms(y.startAt));
}

/**
 * Time in [from, to) that no slot covers, as spans of at least `minMinutes`
 * (the autoDJ plays then). Overlapping slots are merged first.
 */
export function scheduleGaps(slots: Array<Slot>, from: string, to: string, minMinutes = 60): Array<Span> {
  const a = ms(from);
  const b = ms(to);
  const min = minMinutes * 60_000;
  const gaps: Array<Span> = [];
  let cursor = a;
  for (const s of slotsBetween(slots, from, to)) {
    const start = Math.max(ms(s.startAt), a);
    if (start - cursor >= min) gaps.push({ startAt: new Date(cursor).toISOString(), endAt: new Date(start).toISOString() });
    cursor = Math.max(cursor, ms(s.endAt));
  }
  if (b - cursor >= min) gaps.push({ startAt: new Date(cursor).toISOString(), endAt: new Date(b).toISOString() });
  return gaps;
}

export type ShowDates = { showId: string; show: string; dates: Array<Airing> };
export type RunningOut = { showId: string; show: string; lastDate: string | null; daysLeft: number | null };

const dayNumber = (date: string) => Math.round(ms(`${date}T00:00:00Z`) / 86_400_000);

/**
 * Shows that stop airing soon: last date within `horizonDays` of `today`
 * (station-local "YYYY-MM-DD"), already past (negative `daysLeft`), or none
 * at all (`lastDate` null, listed last). Soonest first.
 */
export function runningOut(shows: Array<ShowDates>, today: string, horizonDays = 14): Array<RunningOut> {
  const rows = shows.map((s) => {
    const lastDate = s.dates.reduce<string | null>((max, a) => (max === null || a.date > max ? a.date : max), null);
    return { showId: s.showId, show: s.show, lastDate, daysLeft: lastDate ? dayNumber(lastDate) - dayNumber(today) : null };
  });
  return rows
    .filter((r) => r.daysLeft === null || r.daysLeft <= horizonDays)
    .sort((x, y) => (x.daysLeft ?? Infinity) - (y.daysLeft ?? Infinity) || x.show.localeCompare(y.show));
}

/** Shows that use airing audio (one date has a file), as in media.ts. */
export const usesAudio = (dates: Array<Airing>) => dates.some((a) => a.media);

/** Airings of audio shows starting in [now, to) that have no file yet. */
export function missingAudio(slots: Array<Slot>, audioShows: Set<string>, now: string, to: string): Array<Slot> {
  return slotsBetween(slots, now, to).filter(
    (s) => audioShows.has(s.showId) && !s.airing.media && ms(s.startAt) >= ms(now),
  );
}

export type ReplayRef = { documentId: string; showId: string | null; airedAt: string | null; published: boolean };
export type RecentAiring = {
  slot: Slot;
  hasAudio: boolean;
  inRediffusions: boolean | null;
  replay: { documentId: string; published: boolean } | null;
};

/**
 * Airings that ended in the last `days` days, newest first, with what
 * followed: audio file, added to the rediffusions (null = unknown, AzuraCast
 * unreachable), replay (matched on show + `airedAt` = start, as replays.ts
 * creates them).
 */
export function recentAirings(
  slots: Array<Slot>,
  replays: Array<ReplayRef>,
  rediffusions: Set<number> | null,
  now: string,
  days = 7,
): Array<RecentAiring> {
  const b = ms(now);
  const a = b - days * 86_400_000;
  return slots
    .filter((s) => ms(s.endAt) <= b && ms(s.endAt) > a)
    .sort((x, y) => ms(y.startAt) - ms(x.startAt))
    .map((slot) => {
      const replay = replays.find(
        (r) => r.showId === slot.showId && r.airedAt !== null && ms(r.airedAt) === ms(slot.startAt),
      );
      const media = slot.airing.media?.id;
      return {
        slot,
        hasAudio: media != null,
        inRediffusions: media == null ? false : rediffusions === null ? null : rediffusions.has(media),
        replay: replay ? { documentId: replay.documentId, published: replay.published } : null,
      };
    });
}

/** "YYYY-MM-DD" and "HH:MM" of an instant in `timeZone`. */
export function localParts(iso: string, timeZone: string): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
