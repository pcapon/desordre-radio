// Run with `npm test` (Node's test runner, TypeScript stripped natively).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localParts, missingAudio, recentAirings, runningOut, scheduleGaps, type Slot } from './dashboard.ts';
import { toInstants, type Airing } from './schedule.ts';

const TZ = 'Europe/Paris';
const slot = (showId: string, airing: Airing): Slot => {
  const { start, end } = toInstants(airing, TZ);
  return { showId, show: showId.toUpperCase(), airing, startAt: start, endAt: end };
};
const at = (date: string, time: string) => toInstants({ date, start: time, end: time }, TZ).start;

test('scheduleGaps merges overlaps and keeps spans of at least minMinutes', () => {
  const slots = [
    slot('a', { date: '2026-12-17', start: '10:00', end: '12:00' }),
    slot('b', { date: '2026-12-17', start: '11:00', end: '13:00' }), // overlaps a
    slot('c', { date: '2026-12-17', start: '13:30', end: '14:00' }), // 30 min gap before: too short
  ];
  const gaps = scheduleGaps(slots, at('2026-12-17', '08:00'), at('2026-12-17', '18:00'), 60).map((g) => [
    localParts(g.startAt, TZ).time,
    localParts(g.endAt, TZ).time,
  ]);
  assert.deepEqual(gaps, [
    ['08:00', '10:00'],
    ['14:00', '18:00'],
  ]);
});

test('scheduleGaps follows airings past midnight (end < start)', () => {
  const slots = [slot('a', { date: '2026-12-17', start: '22:00', end: '02:00' })];
  const gaps = scheduleGaps(slots, at('2026-12-17', '20:00'), at('2026-12-18', '06:00'), 60).map((g) => [
    localParts(g.startAt, TZ),
    localParts(g.endAt, TZ),
  ]);
  assert.deepEqual(gaps, [
    [{ date: '2026-12-17', time: '20:00' }, { date: '2026-12-17', time: '22:00' }],
    [{ date: '2026-12-18', time: '02:00' }, { date: '2026-12-18', time: '06:00' }],
  ]);
});

test('scheduleGaps clips an airing already on air at `from`', () => {
  const slots = [slot('a', { date: '2026-12-17', start: '09:00', end: '11:00' })];
  const gaps = scheduleGaps(slots, at('2026-12-17', '10:00'), at('2026-12-17', '12:00'), 60);
  assert.equal(gaps.length, 1);
  assert.equal(localParts(gaps[0].startAt, TZ).time, '11:00');
});

test('runningOut: within the horizon, past, or no dates (last), soonest first', () => {
  const d = (date: string): Airing => ({ date, start: '10:00', end: '11:00' });
  const rows = runningOut(
    [
      { showId: 'far', show: 'Far', dates: [d('2026-12-20'), d('2027-03-01')] },
      { showId: 'soon', show: 'Soon', dates: [d('2026-12-24'), d('2026-12-20')] },
      { showId: 'none', show: 'None', dates: [] },
      { showId: 'past', show: 'Past', dates: [d('2026-12-01')] },
      { showId: 'edge', show: 'Edge', dates: [d('2026-12-31')] },
    ],
    '2026-12-17',
    14,
  );
  assert.deepEqual(
    rows.map((r) => [r.showId, r.daysLeft]),
    [
      ['past', -16],
      ['soon', 7],
      ['edge', 14],
      ['none', null],
    ],
  );
});

test('missingAudio: only shows that use audio, only airings not started', () => {
  const media = { id: 1, name: 'x.mp3' };
  const slots = [
    slot('audio', { date: '2026-12-17', start: '09:00', end: '11:00' }), // on air: too late
    slot('audio', { date: '2026-12-18', start: '10:00', end: '11:00', media }),
    slot('audio', { date: '2026-12-19', start: '10:00', end: '11:00' }),
    slot('live', { date: '2026-12-19', start: '12:00', end: '13:00' }),
  ];
  const rows = missingAudio(slots, new Set(['audio']), at('2026-12-17', '10:00'), at('2026-12-24', '00:00'));
  assert.deepEqual(
    rows.map((s) => [s.showId, s.airing.date]),
    [['audio', '2026-12-19']],
  );
});

test('recentAirings: ended in the window, newest first, matched to replays and rediffusions', () => {
  const slots = [
    slot('a', { date: '2026-12-15', start: '10:00', end: '11:00', media: { id: 7, name: 'a.mp3' } }),
    slot('a', { date: '2026-12-16', start: '10:00', end: '11:00', media: { id: 8, name: 'b.mp3' } }),
    slot('b', { date: '2026-12-16', start: '20:00', end: '21:00' }),
    slot('b', { date: '2026-12-01', start: '20:00', end: '21:00' }), // too old
    slot('b', { date: '2026-12-17', start: '09:00', end: '11:00' }), // still on air
  ];
  const replays = [
    { documentId: 'r1', showId: 'a', airedAt: slots[0].startAt, published: true },
    { documentId: 'r2', showId: 'b', airedAt: slots[0].startAt, published: false }, // other show
  ];
  const rows = recentAirings(slots, replays, new Set([7]), at('2026-12-17', '10:00'), 7);
  assert.deepEqual(
    rows.map((r) => [r.slot.showId, r.slot.airing.date, r.hasAudio, r.inRediffusions, r.replay?.documentId ?? null]),
    [
      ['b', '2026-12-16', false, false, null],
      ['a', '2026-12-16', true, false, null],
      ['a', '2026-12-15', true, true, 'r1'],
    ],
  );
  // AzuraCast unreachable: unknown for airings with audio.
  assert.equal(recentAirings(slots, [], null, at('2026-12-17', '10:00'), 7)[1].inRediffusions, null);
});
