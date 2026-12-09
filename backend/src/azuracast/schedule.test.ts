// Run with `npm test` (Node's test runner, TypeScript stripped natively).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths,
  currentOrNextAiring,
  datesFrom,
  describeRule,
  fromScheduleItems,
  LAST_WEEK,
  mergeDates,
  ruleDates,
  sameItems,
  toCalendar,
  toInstants,
  toScheduleItems,
  validateCalendar,
  validateRule,
  type Rule,
} from './schedule.ts';

const weekly = (extra: Partial<Rule> = {}): Rule => ({
  repeat: 'weekly',
  days: [4],
  startDate: '2026-12-01',
  endDate: '2026-12-31',
  startTime: '20:00',
  endTime: '22:00',
  ...extra,
});
const dates = (rule: Rule) => ruleDates(rule).map((a) => a.date);

test('weekly: every matching weekday in the range', () => {
  const airings = ruleDates(weekly());
  assert.deepEqual(airings.map((a) => a.date), ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31']);
  assert.deepEqual(airings[0], { date: '2026-12-03', start: '20:00', end: '22:00' });
  assert.deepEqual(dates(weekly({ startDate: '2026-12-10', endDate: '2026-12-24' })), ['2026-12-10', '2026-12-17', '2026-12-24']);
});

test('monthly: 1st and 3rd Thursday', () => {
  const r = weekly({ repeat: 'monthly', weeks: [1, 3], startDate: '2026-11-01' });
  assert.deepEqual(dates(r), ['2026-11-05', '2026-11-19', '2026-12-03', '2026-12-17']);
});

test('monthly: last Friday, even when it is the 4th', () => {
  const r = weekly({ repeat: 'monthly', days: [5], weeks: [LAST_WEEK], startDate: '2027-01-01', endDate: '2027-02-28' });
  // Jan 2027: Fridays 1,8,15,22,29 → 29 (5th). Feb 2027: 5,12,19,26 → 26 (4th).
  assert.deepEqual(dates(r), ['2027-01-29', '2027-02-26']);
});

test('monthly: every 2 months from the start date', () => {
  const r = weekly({ repeat: 'monthly', weeks: [1], everyMonths: 2, startDate: '2026-11-01', endDate: '2027-03-31' });
  assert.deepEqual(dates(r), ['2026-11-05', '2027-01-07', '2027-03-04']);
});

test('validateRule', () => {
  assert.deepEqual(validateRule(weekly()), []);
  assert.match(validateRule(weekly({ days: [] }))[0], /at least one day/);
  assert.match(validateRule(weekly({ repeat: 'monthly' }))[0], /week of the month/);
  assert.match(validateRule(weekly({ endDate: '2026-11-01' }))[0], /before/);
  assert.match(validateRule(weekly({ endDate: '2030-01-01' }))[0], /2 years/);
  assert.match(validateRule(weekly({ endTime: '20:00' }))[0], /equal/);
});

test('mergeDates: added airings replace the same day, sorted', () => {
  const merged = mergeDates(
    [{ date: '2026-12-10', start: '20:00', end: '22:00' }, { date: '2026-12-03', start: '20:00', end: '22:00' }],
    [{ date: '2026-12-03', start: '21:00', end: '23:00' }, { date: '2026-12-01', start: '18:00', end: '19:00' }],
  );
  assert.deepEqual(merged.map((a) => `${a.date} ${a.start}`), ['2026-12-01 18:00', '2026-12-03 21:00', '2026-12-10 20:00']);
});

test('toCalendar: parses form/API/DB values, validateCalendar', () => {
  const cal = toCalendar(
    JSON.stringify({ dates: [{ date: '2026-12-10', start: '20:00:00.000', end: '22:00' }, { date: '2026-12-03', start: '20:00', end: '22:00' }] }),
  );
  assert.deepEqual(cal.dates.map((a) => a.date), ['2026-12-03', '2026-12-10']);
  assert.equal(cal.dates[1].start, '20:00');
  assert.deepEqual(cal.rules, []);
  assert.deepEqual(toCalendar(null), { dates: [], rules: [] });
  assert.deepEqual(validateCalendar(cal), []);
  assert.match(validateCalendar({ dates: [{ date: '2026-02-30', start: '20:00', end: '21:00' }], rules: [] })[0], /not a date/);
  const twice = { date: '2026-12-03', start: '20:00', end: '22:00' };
  assert.match(validateCalendar({ dates: [twice, twice], rules: [] })[0], /twice/);
  assert.deepEqual(datesFrom(cal, '2026-12-04').map((a) => a.date), ['2026-12-10']);
});

test('AzuraCast items round trip and comparison', () => {
  const items = toScheduleItems(ruleDates(weekly({ endDate: '2026-12-10' })));
  assert.deepEqual(items[0], {
    start_time: 2000,
    end_time: 2200,
    start_date: '2026-12-03',
    end_date: '2026-12-03',
    days: [],
    loop_once: false,
  });
  const fromAzura = items.map((i, n) => ({ ...i, id: n, prevent_requests: false }));
  assert.ok(sameItems([...fromAzura].reverse(), items));
  assert.ok(!sameItems(items.slice(1), items));
});

test('import a hand-made AzuraCast schedule', () => {
  const cal = fromScheduleItems(
    [
      { start_time: 2130, end_time: 2230, start_date: null, end_date: null, days: [6] },
      { start_time: 900, end_time: 1000, start_date: '2026-12-24', end_date: '2026-12-24', days: [] },
    ],
    '2026-12-01',
    '2026-12-31',
  );
  assert.deepEqual(cal.dates.map((a) => `${a.date} ${a.start}`), [
    '2026-12-05 21:30',
    '2026-12-12 21:30',
    '2026-12-19 21:30',
    '2026-12-24 09:00',
    '2026-12-26 21:30',
  ]);
  assert.equal(cal.rules.length, 1);
  assert.equal(cal.rules[0].endDate, '2026-12-31');
});

test('addMonths clamps to the end of the month', () => {
  assert.equal(addMonths('2026-11-30', 3), '2027-02-28');
  assert.equal(addMonths('2026-12-02', 1), '2027-01-02');
});

test('instants: station time zone, DST, overnight', () => {
  assert.deepEqual(toInstants({ date: '2026-07-14', start: '22:15', end: '23:00' }, 'Europe/Paris'), {
    start: '2026-07-14T20:15:00.000Z',
    end: '2026-07-14T21:00:00.000Z',
    local: { date: '2026-07-14', start: '22:15', end: '23:00' },
  });
  assert.deepEqual(toInstants({ date: '2026-12-05', start: '23:00', end: '02:00' }, 'Europe/Paris'), {
    start: '2026-12-05T22:00:00.000Z',
    end: '2026-12-06T01:00:00.000Z',
    local: { date: '2026-12-05', start: '23:00', end: '02:00' },
  });
});

test('describeRule', () => {
  assert.equal(describeRule(weekly()), 'Thu · 20:00–22:00');
  assert.equal(
    describeRule(weekly({ repeat: 'monthly', days: [2], weeks: [LAST_WEEK, 1, 3], everyMonths: 2 })),
    '1st, 3rd & last Tue of the month, every 2 months · 20:00–22:00',
  );
  assert.equal(describeRule(weekly({ days: [1, 2, 3, 4, 5, 6, 7] })), 'Daily · 20:00–22:00');
});

test('airing audio: kept by toCalendar and mergeDates, stripped from instants', () => {
  const media = { id: 12, name: 'show.mp3', duration: 3600 };
  const cal = toCalendar({ dates: [{ date: '2026-12-10', start: '20:00', end: '22:00', media }, { date: '2026-12-11', start: '20:00', end: '22:00', media: { id: 'x' } }] });
  assert.deepEqual(cal.dates[0].media, media);
  assert.equal(cal.dates[1].media, undefined);
  // Re-applying a pattern changes the times but keeps the day's file.
  const merged = mergeDates(cal.dates, [{ date: '2026-12-10', start: '21:00', end: '23:00' }]);
  assert.deepEqual(merged[0], { date: '2026-12-10', start: '21:00', end: '23:00', media });
  assert.deepEqual(toInstants(cal.dates[0], 'UTC').local, { date: '2026-12-10', start: '20:00', end: '22:00' });
});

test('currentOrNextAiring: on air until its end, then the next one', () => {
  const cal = toCalendar({ dates: [{ date: '2026-12-10', start: '23:00', end: '01:00' }, { date: '2026-12-12', start: '20:00', end: '22:00' }] });
  const at = (iso: string) => currentOrNextAiring(cal, new Date(iso), 'Europe/Paris')?.date;
  assert.equal(at('2026-12-10T12:00:00Z'), '2026-12-10');
  assert.equal(at('2026-12-10T23:30:00Z'), '2026-12-10'); // 00:30 Paris, still on air
  assert.equal(at('2026-12-11T00:00:00Z'), '2026-12-12'); // ended at 01:00 Paris
  assert.equal(at('2026-12-12T21:00:00Z'), undefined);
});

test('airing titles: cleaned, kept across merges, exposed in local', () => {
  const cal = toCalendar({
    dates: [
      { date: '2026-12-10', start: '20:00', end: '22:00', title: '  Capon   invite Eendracht ' },
      { date: '2026-12-17', start: '20:00', end: '22:00', title: '   ' },
    ],
  });
  assert.equal(cal.dates[0].title, 'Capon invite Eendracht');
  assert.equal('title' in cal.dates[1], false);
  assert.equal(toCalendar({ dates: [{ date: '2026-12-10', start: '20:00', end: '22:00', title: 'x'.repeat(500) }] }).dates[0].title?.length, 200);

  const merged = mergeDates(cal.dates, [{ date: '2026-12-10', start: '21:00', end: '23:00' }]);
  assert.equal(merged[0].title, 'Capon invite Eendracht');
  assert.equal(merged[0].start, '21:00');

  assert.deepEqual(toInstants(cal.dates[0], 'Europe/Paris').local, {
    date: '2026-12-10',
    start: '20:00',
    end: '22:00',
    title: 'Capon invite Eendracht',
  });
});

test('airing images: validated, kept across merges, exposed in local', () => {
  const cal = toCalendar({
    dates: [
      { date: '2026-12-10', start: '20:00', end: '22:00', image: { id: 7, url: '/uploads/eendracht.jpg', name: 'eendracht.jpg', extra: 1 } },
      { date: '2026-12-17', start: '20:00', end: '22:00', image: { id: 'x', url: '' } },
    ],
  });
  assert.deepEqual(cal.dates[0].image, { id: 7, url: '/uploads/eendracht.jpg', name: 'eendracht.jpg' });
  assert.equal('image' in cal.dates[1], false);
  assert.deepEqual(mergeDates(cal.dates, [{ date: '2026-12-10', start: '21:00', end: '23:00' }])[0].image?.id, 7);
  assert.equal(toInstants(cal.dates[0], 'Europe/Paris').local.image?.url, '/uploads/eendracht.jpg');
});
