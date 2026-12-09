/**
 * Show air dates → AzuraCast schedule items.
 *
 * A show's `schedule` (custom field `global::airing-calendar`, JSON) is:
 * - `dates`: the explicit list of airings, one per day, picked on a calendar in
 *   the admin. This is the source of truth.
 * - `rules`: the patterns ("every Thursday…") the editor applied to fill the
 *   calendar, kept only to show the show's regular slot on the site.
 *
 * Pure (no Strapi, no I/O, no Node API): shared by the server (`npm test`) and
 * the admin calendar input. Dates are "YYYY-MM-DD" and times "HH:MM", both
 * wall-clock in the station's time zone, like AzuraCast schedule items: no time
 * zone math until `toInstants` (for the site's "next airing").
 *
 * Every airing becomes one dated AzuraCast item (start_date = end_date).
 */

/**
 * Audio of a pre-recorded airing: a file uploaded to AzuraCast from the admin
 * (src/azuracast/media.ts). Only its AzuraCast media ID is kept here.
 */
export type AiringMedia = { id: number; name: string; duration?: number };

/** An image of the Strapi media library (upload file `id`, `url` as Strapi serves it). */
export type AiringImage = { id: number; url: string; name?: string };

/**
 * One airing, station-local. `end` < `start` means it ends the next day.
 * `title` (optional, e.g. "Capon invite Eendracht") names this airing on air
 * and on the site; without it, "Diffusion du <date>" is used on air.
 * `image` (optional) replaces the show cover for this airing.
 */
export type Airing = {
  date: string;
  start: string;
  end: string;
  title?: string;
  image?: AiringImage;
  media?: AiringMedia;
};

/** Longest airing title kept (AzuraCast's title tag is 255 characters). */
export const AIRING_TITLE_MAX = 200;

/** A pattern applied in the admin to add (or remove) dates over [startDate, endDate]. */
export type Rule = {
  repeat: 'weekly' | 'monthly';
  /** ISO weekdays, 1 = Monday … 7 = Sunday. */
  days: Array<number>;
  /** Monthly: weeks of the month, 1–4, or LAST_WEEK. */
  weeks?: Array<number>;
  /** Monthly: 1 = every month, 2 = every other month… counted from `startDate`. */
  everyMonths?: number;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
};

export type Calendar = { dates: Array<Airing>; rules: Array<Rule> };

/** AzuraCast playlist schedule item (the fields we set). */
export type ScheduleItem = {
  start_time: number;
  end_time: number;
  start_date: string | null;
  end_date: string | null;
  days: Array<number> | null;
  loop_once?: boolean;
};

/** In `Rule.weeks`: the last such weekday of the month (4th or 5th). */
export const LAST_WEEK = -1;

/** Longest range a rule may cover, so a typo can't generate thousands of dates. */
const MAX_RULE_DAYS = 2 * 366;

// ---- date helpers ("YYYY-MM-DD", calendar math in UTC) ----------------------

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const toUtc = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const fmt = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  const d = toUtc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return fmt(d);
}

export function addMonths(date: string, months: number): string {
  const d = toUtc(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, daysInMonth(fmt(d))));
  return fmt(d);
}

const daysBetween = (from: string, to: string) => Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / 86_400_000);

/** 1 = Monday … 7 = Sunday (ISO, same as AzuraCast `days`). */
export const isoWeekday = (date: string) => ((toUtc(date).getUTCDay() + 6) % 7) + 1;

export const daysInMonth = (date: string) => {
  const d = toUtc(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
};

const monthIndex = (date: string) => {
  const d = toUtc(date);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
};

const isDate = (v: unknown): v is string => typeof v === 'string' && DATE.test(v) && fmt(toUtc(v)) === v;

/** "21:00:00.000" (Strapi time) or "21:00" → "21:00". */
export const hhmm = (time: string | null | undefined) => (time ?? '').slice(0, 5);

const byDate = (a: Airing, b: Airing) => (a.date + a.start).localeCompare(b.date + b.start);

function toMedia(raw: unknown): AiringMedia | undefined {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = Number(m.id);
  if (!Number.isInteger(id) || id <= 0) return undefined;
  const duration = Number(m.duration);
  return { id, name: String(m.name ?? ''), ...(duration > 0 ? { duration: Math.round(duration) } : {}) };
}

function toImage(raw: unknown): AiringImage | undefined {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = Number(m.id);
  const url = typeof m.url === 'string' ? m.url : '';
  if (!Number.isInteger(id) || id <= 0 || !url) return undefined;
  return { id, url, ...(typeof m.name === 'string' && m.name ? { name: m.name } : {}) };
}

// ---- rules ------------------------------------------------------------------

function matchesMonthly(rule: Rule, date: string): boolean {
  const day = toUtc(date).getUTCDate();
  const nth = Math.ceil(day / 7); // 1..5
  const isLast = day + 7 > daysInMonth(date);
  const weeks = rule.weeks ?? [];
  const weekOk = (nth <= 4 && weeks.includes(nth)) || (isLast && weeks.includes(LAST_WEEK));
  if (!weekOk) return false;
  const every = Math.max(1, rule.everyMonths ?? 1);
  const diff = monthIndex(date) - monthIndex(rule.startDate);
  return diff >= 0 && diff % every === 0;
}

/** Does `rule` put an airing on `date`? */
export function ruleMatches(rule: Rule, date: string): boolean {
  if (date < rule.startDate || date > rule.endDate) return false;
  if (!rule.days.includes(isoWeekday(date))) return false;
  return rule.repeat === 'weekly' || matchesMonthly(rule, date);
}

/** Human-readable problems with a rule (empty = valid). */
export function validateRule(rule: Rule): Array<string> {
  const errors: Array<string> = [];
  if (!TIME.test(rule.startTime) || !TIME.test(rule.endTime)) errors.push('start and end times are required');
  else if (rule.startTime === rule.endTime) errors.push('start and end times are equal');
  if (!rule.days.length) errors.push('pick at least one day');
  if (rule.repeat === 'monthly' && !rule.weeks?.length) errors.push('pick at least one week of the month');
  if (!isDate(rule.startDate) || !isDate(rule.endDate)) errors.push('"from" and "until" dates are required');
  else if (rule.endDate < rule.startDate) errors.push('"until" is before "from"');
  else if (daysBetween(rule.startDate, rule.endDate) > MAX_RULE_DAYS) errors.push('the range is longer than 2 years');
  return errors;
}

/** The airings a (valid) rule generates, sorted. */
export function ruleDates(rule: Rule): Array<Airing> {
  const airings: Array<Airing> = [];
  for (let date = rule.startDate; date <= rule.endDate; date = addDays(date, 1)) {
    if (ruleMatches(rule, date)) airings.push({ date, start: rule.startTime, end: rule.endTime });
  }
  return airings;
}

// ---- calendar ---------------------------------------------------------------

const numbers = (v: unknown) => (Array.isArray(v) ? v.map(Number).filter(Number.isInteger) : []);

/** Field value (admin form, API or DB; object or JSON string) → a clean Calendar. */
export function toCalendar(raw: unknown): Calendar {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      value = null;
    }
  }
  const obj = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const dates = (Array.isArray(obj.dates) ? obj.dates : [])
    .map((d: Record<string, unknown>): Airing => {
      const media = toMedia(d?.media);
      const image = toImage(d?.image);
      const title = typeof d?.title === 'string' ? d.title.trim().replace(/\s+/g, ' ').slice(0, AIRING_TITLE_MAX) : '';
      return {
        date: String(d?.date ?? ''),
        start: hhmm(String(d?.start ?? '')),
        end: hhmm(String(d?.end ?? '')),
        ...(title ? { title } : {}),
        ...(image ? { image } : {}),
        ...(media ? { media } : {}),
      };
    })
    .sort(byDate);
  const rules = (Array.isArray(obj.rules) ? obj.rules : []).map(
    (r: Record<string, unknown>): Rule => ({
      repeat: r?.repeat === 'monthly' ? 'monthly' : 'weekly',
      days: numbers(r?.days),
      ...(r?.repeat === 'monthly' ? { weeks: numbers(r?.weeks), everyMonths: Math.max(1, Number(r?.everyMonths) || 1) } : {}),
      startDate: String(r?.startDate ?? ''),
      endDate: String(r?.endDate ?? ''),
      startTime: hhmm(String(r?.startTime ?? '')),
      endTime: hhmm(String(r?.endTime ?? '')),
    }),
  );
  return { dates, rules };
}

/** Human-readable problems with the dates (empty = valid). */
export function validateCalendar(calendar: Calendar): Array<string> {
  const errors: Array<string> = [];
  const seen = new Set<string>();
  for (const a of calendar.dates) {
    if (!isDate(a.date)) errors.push(`"${a.date}" is not a date`);
    else if (!TIME.test(a.start) || !TIME.test(a.end)) errors.push(`${a.date}: start and end times are required`);
    else if (a.start === a.end) errors.push(`${a.date}: start and end times are equal`);
    if (seen.has(a.date)) errors.push(`${a.date} is listed twice`);
    seen.add(a.date);
  }
  return errors;
}

/**
 * `dates` with `added` merged in, sorted. An added airing replaces the one on
 * the same day (new times) but keeps its title, image and audio unless it brings its own.
 */
export function mergeDates(dates: Array<Airing>, added: Array<Airing>): Array<Airing> {
  const existing = new Map(dates.map((a) => [a.date, a]));
  const merged = added.map((a) => {
    const old = existing.get(a.date);
    const title = a.title ?? old?.title;
    const image = a.image ?? old?.image;
    const media = a.media ?? old?.media;
    return { ...a, ...(title ? { title } : {}), ...(image ? { image } : {}), ...(media ? { media } : {}) };
  });
  const replaced = new Set(added.map((a) => a.date));
  return [...dates.filter((a) => !replaced.has(a.date)), ...merged].sort(byDate);
}

/** Airings from `from` on (the past ones stay in the show as history). */
export const datesFrom = (calendar: Calendar, from: string) => calendar.dates.filter((a) => a.date >= from);

// ---- AzuraCast mapping --------------------------------------------------------

const toInt = (time: string) => Number(time.replace(':', ''));
const fromInt = (n: number) => `${String(Math.floor(n / 100)).padStart(2, '0')}:${String(n % 100).padStart(2, '0')}`;

export function toScheduleItems(airings: Array<Airing>): Array<ScheduleItem> {
  return airings.map((a) => ({
    start_time: toInt(a.start),
    end_time: toInt(a.end),
    start_date: a.date,
    end_date: a.date,
    days: [],
    loop_once: false,
  }));
}

const itemKey = (i: ScheduleItem) =>
  [i.start_time, i.end_time, i.start_date ?? '', i.end_date ?? '', [...(i.days ?? [])].sort().join(',')].join('|');

/** Same schedule, ignoring item order and fields we don't manage. */
export function sameItems(a: Array<ScheduleItem>, b: Array<ScheduleItem>): boolean {
  const ka = a.map(itemKey).sort();
  const kb = b.map(itemKey).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i]);
}

/**
 * Calendar equivalent to a hand-made AzuraCast schedule (one-time import),
 * dates in [from, to]. A single-date item becomes that date; anything else a
 * weekly rule (no days in AzuraCast = every day), clipped to [from, to].
 */
export function fromScheduleItems(items: Array<ScheduleItem>, from: string, to: string): Calendar {
  let calendar: Calendar = { dates: [], rules: [] };
  for (const i of items) {
    const times = { start: fromInt(i.start_time), end: fromInt(i.end_time) };
    if (i.start_date && i.start_date === i.end_date) {
      if (i.start_date >= from) calendar.dates = mergeDates(calendar.dates, [{ date: i.start_date, ...times }]);
      continue;
    }
    const rule: Rule = {
      repeat: 'weekly',
      days: i.days?.length ? [...i.days].sort() : [1, 2, 3, 4, 5, 6, 7],
      startDate: i.start_date && i.start_date > from ? i.start_date : from,
      endDate: i.end_date && i.end_date < to ? i.end_date : to,
      startTime: times.start,
      endTime: times.end,
    };
    if (rule.endDate < rule.startDate) continue;
    calendar = { dates: mergeDates(calendar.dates, ruleDates(rule)), rules: [...calendar.rules, rule] };
  }
  return calendar;
}

// ---- summaries (admin) -------------------------------------------------------------

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEK_NAMES: Record<number, string> = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', [LAST_WEEK]: 'last' };
const join = (items: Array<string>) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} & ${items[items.length - 1]}`;
const weekOrder = (w: number) => (w === LAST_WEEK ? 5 : w);

/** "1st & 3rd Tue of the month · 19:00–21:00", "Daily · 21:30–22:30". */
export function describeRule(r: Rule): string {
  const days = [...r.days].sort();
  const dayText = days.length === 7 ? 'Daily' : join(days.map((d) => DAY_NAMES[d - 1]));
  let rule = dayText || 'No day';
  if (r.repeat === 'monthly') {
    const weeks = [...(r.weeks ?? [])].sort((a, b) => weekOrder(a) - weekOrder(b)).map((w) => WEEK_NAMES[w]);
    rule = `${join(weeks) || '?'} ${dayText} of the month`;
    if ((r.everyMonths ?? 1) > 1) rule += `, every ${r.everyMonths} months`;
  }
  return `${rule} · ${r.startTime}–${r.endTime}`;
}

// ---- instants (for the site) ----------------------------------------------------

/** Offset (ms) of `timeZone` from UTC at the instant `utcMs`. */
function zoneOffset(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return wall - Math.floor(utcMs / 1000) * 1000;
}

function wallToIso(date: string, time: string, timeZone: string): string {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let utc = wall - zoneOffset(wall, timeZone);
  utc = wall - zoneOffset(utc, timeZone); // second pass settles DST changes
  return new Date(utc).toISOString();
}

/** Real start/end instants (ISO, UTC) of an airing in the station's time zone, plus the airing itself (without its audio). */
export function toInstants(a: Airing, timeZone: string): { start: string; end: string; local: Airing } {
  const endDate = a.end <= a.start ? addDays(a.date, 1) : a.date;
  const local = {
    date: a.date,
    start: a.start,
    end: a.end,
    ...(a.title ? { title: a.title } : {}),
    ...(a.image ? { image: a.image } : {}),
  };
  return { start: wallToIso(a.date, a.start, timeZone), end: wallToIso(endDate, a.end, timeZone), local };
}

/**
 * The airing on air at `now`, else the next one: the first whose end is after
 * `now`. Its audio is the one the show's playlist must hold.
 */
export function currentOrNextAiring(calendar: Calendar, now: Date, timeZone: string): Airing | undefined {
  const t = now.getTime();
  return calendar.dates.find((a) => new Date(toInstants(a, timeZone).end).getTime() > t);
}
