/**
 * Full-page radio calendar (admin menu "Calendar", registered in
 * src/admin/app.tsx). Week view: a 24 h time grid with one block per airing
 * and a "now" line; month view: a grid of days. An agenda of the visible days
 * sits on the left. Data: `GET /azuracast/calendar` (dashboard-route.ts), all
 * times station-local. The view and date live in the URL (?view=&date=).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import styled from 'styled-components';
import { Box, Button, Flex, IconButton, Loader, Typography } from '@strapi/design-system';
import { ChevronLeft, ChevronRight } from '@strapi/icons';
import { getFetchClient, Layouts, Page } from '@strapi/strapi/admin';
import { addDays, daysInMonth, isoWeekday } from '../../azuracast/schedule';
import { localParts } from '../../azuracast/dashboard';
import { dayLabel, showPath, type AiringView } from '../components/dashboard/data';

type CalendarAiring = AiringView & { usesAudio: boolean };
type CalendarData = { now: string; today: string; timeZone: string; airings: Array<CalendarAiring> };
type View = 'week' | 'month';

const HOUR_PX = 56;
const DAY_MIN = 24 * 60;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---- dates ----------------------------------------------------------------------------

const weekStart = (date: string) => addDays(date, 1 - isoWeekday(date));
const monthStart = (date: string) => `${date.slice(0, 8)}01`;
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const fmt = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });

/** Days shown: Monday→Sunday for a week; whole weeks covering the month. */
function range(view: View, date: string) {
  if (view === 'week') {
    const from = weekStart(date);
    return { from, to: addDays(from, 7) };
  }
  const first = monthStart(date);
  const from = weekStart(first);
  const to = addDays(weekStart(addDays(first, daysInMonth(first) - 1)), 7);
  return { from, to };
}

function daysBetween(from: string, to: string) {
  const days: Array<string> = [];
  for (let d = from; d < to; d = addDays(d, 1)) days.push(d);
  return days;
}

function title(view: View, date: string) {
  if (view === 'month') return fmt(date, { month: 'long', year: 'numeric' });
  const from = weekStart(date);
  const to = addDays(from, 6);
  return from.slice(0, 7) === to.slice(0, 7)
    ? `${fmt(from, { day: 'numeric' })} – ${fmt(to, { day: 'numeric', month: 'long', year: 'numeric' })}`
    : `${fmt(from, { day: 'numeric', month: 'short' })} – ${fmt(to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

// ---- show colours ---------------------------------------------------------------------

const TONES = ['primary', 'success', 'warning', 'secondary', 'alternative', 'danger'] as const;
type Tone = (typeof TONES)[number];

function toneOf(showId: string): Tone {
  let h = 0;
  for (const c of showId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
}

// ---- data -----------------------------------------------------------------------------

function useCalendar(from: string, to: string) {
  const [state, setState] = useState<{ data?: CalendarData; error?: string; loading: boolean }>({ loading: true });
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const { data } = await getFetchClient().get<CalendarData>(`/azuracast/calendar?from=${from}&to=${to}`);
        if (!cancelled) setState({ data, loading: false });
      } catch (err) {
        const e = err as { response?: { data?: { error?: { message?: string } } }; message?: string };
        if (!cancelled)
          setState((s) => ({ data: s.data, loading: false, error: e?.response?.data?.error?.message ?? e?.message ?? String(err) }));
      }
    };
    setState((s) => ({ ...s, loading: true }));
    void load();
    const timer = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [from, to]);
  return state;
}

/** Station-local "now", refreshed every 30 s. */
function useNow(timeZone: string | undefined) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return timeZone ? { ...localParts(now.toISOString(), timeZone), iso: now.toISOString() } : null;
}

const isOnAir = (a: CalendarAiring, nowIso: string | undefined) =>
  nowIso !== undefined && a.startAt <= nowIso && nowIso < a.endAt;

// ---- page -----------------------------------------------------------------------------

export default function CalendarPage() {
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'month' ? 'month' : 'week';
  const param = params.get('date') ?? '';
  const [fallbackToday] = useState(() => localParts(new Date().toISOString(), 'Europe/Paris').date);
  const date = DATE.test(param) ? param : fallbackToday;
  const { from, to } = range(view, date);
  const { data, error, loading } = useCalendar(from, to);
  const now = useNow(data?.timeZone);
  const today = now?.date ?? data?.today ?? fallbackToday;

  const go = (next: { view?: View; date?: string }) =>
    setParams({ view: next.view ?? view, date: next.date ?? date }, { replace: false });
  const step = (dir: 1 | -1) => {
    if (view === 'week') return go({ date: addDays(date, 7 * dir) });
    const first = monthStart(date);
    return go({ date: dir === 1 ? addDays(first, daysInMonth(first)) : monthStart(addDays(first, -1)) });
  };

  const airings = data?.airings ?? [];
  const inMonth = view === 'month' ? airings.filter((a) => a.date.slice(0, 7) === date.slice(0, 7)) : airings;

  return (
    <Page.Main>
      <Page.Title>Calendar</Page.Title>
      <Layouts.Header
        title={title(view, date)}
        subtitle={
          <Flex gap={2}>
            <Typography variant="epsilon" textColor="neutral600">
              {inMonth.length} airing{inMonth.length === 1 ? '' : 's'}
              {data && data.timeZone ? ` · ${data.timeZone}` : ''}
            </Typography>
            {loading && <Loader small>Loading</Loader>}
            {error && (
              <Typography variant="pi" textColor="danger600">
                {error}
              </Typography>
            )}
          </Flex>
        }
        primaryAction={
          <Flex gap={2}>
            <Segmented>
              {(['week', 'month'] as const).map((v) => (
                <Button key={v} size="S" variant={v === view ? 'secondary' : 'tertiary'} onClick={() => go({ view: v })}>
                  {v === 'week' ? 'Week' : 'Month'}
                </Button>
              ))}
            </Segmented>
            <Button size="S" variant="tertiary" onClick={() => go({ date: today })}>
              Today
            </Button>
            <IconButton label="Previous" variant="tertiary" onClick={() => step(-1)}>
              <ChevronLeft />
            </IconButton>
            <IconButton label="Next" variant="tertiary" onClick={() => step(1)}>
              <ChevronRight />
            </IconButton>
          </Flex>
        }
      />
      <Layouts.Content>
        {!data && loading ? (
          <Page.Loading />
        ) : (
          <Frame>
            <Agenda airings={inMonth} today={today} nowIso={now?.iso} />
            <Box background="neutral0" hasRadius shadow="tableShadow" style={{ overflow: 'hidden', minWidth: 0 }}>
              {view === 'week' ? (
                <WeekGrid days={daysBetween(from, to)} airings={airings} today={today} now={now} />
              ) : (
                <MonthGrid
                  days={daysBetween(from, to)}
                  month={date.slice(0, 7)}
                  airings={airings}
                  today={today}
                  openWeek={(d) => go({ view: 'week', date: d })}
                />
              )}
            </Box>
          </Frame>
        )}
      </Layouts.Content>
    </Page.Main>
  );
}

const Segmented = styled.div`
  display: flex;
  gap: 2px;
  padding: 2px;
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme }) => theme.colors.neutral150};
`;

const Frame = styled.div`
  display: grid;
  grid-template-columns: 28rem minmax(0, 1fr);
  gap: ${({ theme }) => theme.spaces[4]};
  height: calc(100vh - 19rem);
  min-height: 48rem;

  & > * {
    height: 100%;
  }
`;

// ---- agenda ---------------------------------------------------------------------------

const AgendaBox = styled.div`
  overflow-y: auto;
  padding: ${({ theme }) => theme.spaces[4]};
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme }) => theme.colors.neutral0};
  box-shadow: ${({ theme }) => theme.shadows.tableShadow};
`;

const DayHeading = styled.div<{ $today: boolean }>`
  position: sticky;
  top: calc(-1 * ${({ theme }) => theme.spaces[4]});
  z-index: 1;
  padding: ${({ theme }) => `${theme.spaces[2]} ${theme.spaces[3]}`};
  margin: ${({ theme }) => `${theme.spaces[3]} 0 ${theme.spaces[1]}`};
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme, $today }) => ($today ? theme.colors.primary100 : theme.colors.neutral100)};
  &:first-child {
    margin-top: 0;
  }
`;

const AgendaItem = styled(RouterLink)<{ $tone: Tone }>`
  display: block;
  padding: ${({ theme }) => `${theme.spaces[2]} ${theme.spaces[3]}`};
  border-left: 3px solid ${({ theme, $tone }) => theme.colors[`${$tone}500`]};
  margin: ${({ theme }) => `${theme.spaces[2]} 0 ${theme.spaces[2]} ${theme.spaces[2]}`};
  text-decoration: none;
  &:hover {
    background: ${({ theme }) => theme.colors.neutral100};
  }
`;

function Agenda({ airings, today, nowIso }: { airings: Array<CalendarAiring>; today: string; nowIso?: string }) {
  const byDay = useMemo(() => {
    const groups = new Map<string, Array<CalendarAiring>>();
    for (const a of airings) groups.set(a.date, [...(groups.get(a.date) ?? []), a]);
    return [...groups.entries()];
  }, [airings]);

  return (
    <AgendaBox>
      {byDay.length === 0 && (
        <Typography variant="omega" textColor="neutral600">
          No airing in this period.
        </Typography>
      )}
      {byDay.map(([date, items]) => (
        <div key={date}>
          <DayHeading $today={date === today}>
            <Typography variant="omega" fontWeight="bold" textColor={date === today ? 'primary600' : 'neutral800'}>
              {date === today ? `Today, ${fmt(date, { day: 'numeric', month: 'short' })}` : fmt(date, { weekday: 'long', day: 'numeric', month: 'short' })}
            </Typography>
          </DayHeading>
          {items.map((a) => {
            const live = isOnAir(a, nowIso);
            return (
              <AgendaItem key={`${a.showId}-${a.date}`} to={showPath(a.showId)} $tone={toneOf(a.showId)}>
                <Typography variant="omega" fontWeight="semiBold" textColor="neutral800" tag="div">
                  {a.show}
                </Typography>
                {a.title && (
                  <Typography variant="pi" textColor="neutral600" tag="div">
                    {a.title}
                  </Typography>
                )}
                <Flex gap={2} paddingTop={1}>
                  <Typography variant="pi" textColor={live ? 'danger600' : 'neutral600'} fontWeight={live ? 'bold' : undefined}>
                    {a.start} – {a.end}
                    {live ? ' (on air)' : ''}
                  </Typography>
                  <AudioState airing={a} />
                </Flex>
              </AgendaItem>
            );
          })}
        </div>
      ))}
    </AgendaBox>
  );
}

function AudioState({ airing }: { airing: CalendarAiring }) {
  if (airing.hasAudio) return <Typography variant="pi" textColor="success600" title="Audio uploaded">♪</Typography>;
  if (airing.usesAudio && airing.endAt > new Date().toISOString())
    return (
      <Typography variant="pi" textColor="warning600" title="This show airs uploaded audio and this date has none yet">
        no audio
      </Typography>
    );
  return null;
}

// ---- week view ------------------------------------------------------------------------

type Segment = { airing: CalendarAiring; day: string; start: number; end: number; lane: number; lanes: number };

/** Each airing cut at midnight (end < start runs into the next day), then laid out in lanes where they overlap. */
function segments(airings: Array<CalendarAiring>, days: Array<string>): Map<string, Array<Segment>> {
  const byDay = new Map<string, Array<Segment>>(days.map((d) => [d, []]));
  for (const a of airings) {
    const start = minutes(a.start);
    const end = minutes(a.end);
    const parts =
      end > start
        ? [{ day: a.date, start, end }]
        : [
            { day: a.date, start, end: DAY_MIN },
            { day: addDays(a.date, 1), start: 0, end },
          ];
    for (const p of parts) if (p.end > p.start) byDay.get(p.day)?.push({ airing: a, ...p, lane: 0, lanes: 1 });
  }
  for (const list of byDay.values()) {
    list.sort((x, y) => x.start - y.start || y.end - x.end);
    let cluster: Array<Segment> = [];
    let clusterEnd = -1;
    const close = () => {
      const lanes = Math.max(1, ...cluster.map((s) => s.lane + 1));
      cluster.forEach((s) => (s.lanes = lanes));
    };
    for (const s of list) {
      if (s.start >= clusterEnd) {
        close();
        cluster = [];
      }
      const laneEnds = cluster.reduce<Array<number>>((ends, c) => ((ends[c.lane] = Math.max(ends[c.lane] ?? 0, c.end)), ends), []);
      let lane = laneEnds.findIndex((e) => e <= s.start);
      if (lane === -1) lane = laneEnds.length;
      s.lane = lane;
      cluster.push(s);
      clusterEnd = Math.max(clusterEnd, s.end);
    }
    close();
  }
  return byDay;
}

const GUTTER = '5.6rem';

const WeekHead = styled.div`
  display: grid;
  grid-template-columns: ${GUTTER} repeat(7, minmax(0, 1fr));
  border-bottom: 1px solid ${({ theme }) => theme.colors.neutral150};
`;

const HeadCell = styled.div<{ $today: boolean }>`
  padding: ${({ theme }) => `${theme.spaces[3]} ${theme.spaces[2]}`};
  text-align: center;
  border-bottom: 2px solid ${({ theme, $today }) => ($today ? theme.colors.primary600 : 'transparent')};
  margin-bottom: -1px;
`;

const Count = styled.span`
  display: inline-block;
  min-width: 1.8rem;
  margin-left: ${({ theme }) => theme.spaces[1]};
  padding: 0 0.5rem;
  border-radius: 1rem;
  font-size: 1.1rem;
  line-height: 1.8rem;
  color: ${({ theme }) => theme.colors.neutral600};
  background: ${({ theme }) => theme.colors.neutral150};
`;

const Scroller = styled.div`
  height: calc(100% - 4.6rem);
  overflow-y: auto;
`;

const Body = styled.div`
  position: relative;
  display: grid;
  grid-template-columns: ${GUTTER} repeat(7, minmax(0, 1fr));
  height: ${24 * HOUR_PX}px;
`;

const HourLabel = styled.div`
  position: absolute;
  right: ${({ theme }) => theme.spaces[2]};
  transform: translateY(-50%);
`;

const Column = styled.div<{ $today: boolean }>`
  position: relative;
  border-left: 1px solid ${({ theme }) => theme.colors.neutral150};
  /* hour lines, plus a light hatch on today */
  background-image: ${({ theme, $today }) =>
    [
      `linear-gradient(to bottom, ${theme.colors.neutral150} 1px, transparent 1px)`,
      ...($today ? [`repeating-linear-gradient(135deg, transparent 0 6px, ${theme.colors.neutral100} 6px 7px)`] : []),
    ].join(', ')};
  background-size: ${({ $today }) => ($today ? `100% ${HOUR_PX}px, auto` : `100% ${HOUR_PX}px`)};
`;

const Block = styled(RouterLink)<{ $tone: Tone; $live: boolean }>`
  position: absolute;
  overflow: hidden;
  padding: ${({ theme }) => `${theme.spaces[1]} ${theme.spaces[2]}`};
  border: 1px solid ${({ theme, $tone }) => theme.colors[`${$tone}200`]};
  border-left: 3px solid ${({ theme, $tone }) => theme.colors[`${$tone}500`]};
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme, $tone }) => theme.colors[`${$tone}100`]};
  box-shadow: ${({ theme, $live }) => ($live ? `0 0 0 2px ${theme.colors.danger500}` : 'none')};
  text-decoration: none;
  z-index: 1;
  &:hover {
    z-index: 2;
    box-shadow: ${({ theme }) => theme.shadows.filterShadow};
  }
`;

const NowLine = styled.div`
  position: absolute;
  left: 0;
  right: 0;
  height: 2px;
  z-index: 3;
  pointer-events: none;
  background: ${({ theme }) => theme.colors.danger500};
  &::before {
    content: '';
    position: absolute;
    left: -5px;
    top: -4px;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: ${({ theme }) => theme.colors.danger500};
  }
`;

const NowLabel = styled.div`
  position: absolute;
  right: ${({ theme }) => theme.spaces[1]};
  transform: translateY(-50%);
  z-index: 3;
  padding: 0 0.4rem;
  border-radius: 0.4rem;
  font-size: 1.1rem;
  font-weight: 600;
  color: ${({ theme }) => theme.colors.neutral0};
  background: ${({ theme }) => theme.colors.danger500};
`;

function WeekGrid({
  days,
  airings,
  today,
  now,
}: {
  days: Array<string>;
  airings: Array<CalendarAiring>;
  today: string;
  now: { date: string; time: string; iso: string } | null;
}) {
  const byDay = useMemo(() => segments(airings, days), [airings, days.join()]);
  const scroller = useRef<HTMLDivElement>(null);
  const nowMin = now ? minutes(now.time) : null;
  const showsToday = now !== null && days.includes(now.date);

  // Scroll to an hour before now (this week) or before the week's first airing.
  useLayoutEffect(() => {
    const first = Math.min(...[...byDay.values()].flat().map((s) => s.start), DAY_MIN);
    const target = showsToday && nowMin !== null ? nowMin - 60 : first < DAY_MIN ? first - 30 : 8 * 60;
    scroller.current?.scrollTo({ top: Math.max(0, (target / 60) * HOUR_PX) });
    // Only when the week changes, not every minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days[0]]);

  return (
    <>
      <WeekHead>
        <div />
        {days.map((d) => (
          <HeadCell key={d} $today={d === today}>
            <Typography variant="omega" fontWeight={d === today ? 'bold' : 'semiBold'} textColor={d === today ? 'primary600' : 'neutral700'}>
              {dayLabel(d)}
            </Typography>
            {(byDay.get(d)?.length ?? 0) > 0 && <Count>{byDay.get(d)?.length}</Count>}
          </HeadCell>
        ))}
      </WeekHead>
      <Scroller ref={scroller}>
        <Body>
          <div style={{ position: 'relative' }}>
            {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => (
              <HourLabel key={h} style={{ top: h * HOUR_PX }}>
                <Typography variant="pi" textColor="neutral500">
                  {String(h).padStart(2, '0')}:00
                </Typography>
              </HourLabel>
            ))}
            {showsToday && nowMin !== null && <NowLabel style={{ top: (nowMin / 60) * HOUR_PX }}>{now?.time}</NowLabel>}
          </div>
          {days.map((d) => (
            <Column key={d} $today={d === today}>
              {(byDay.get(d) ?? []).map((s) => (
                <AiringBlock key={`${s.airing.showId}-${s.airing.date}-${s.start}`} segment={s} nowIso={now?.iso} />
              ))}
              {d === now?.date && nowMin !== null && <NowLine style={{ top: (nowMin / 60) * HOUR_PX - 1 }} />}
            </Column>
          ))}
        </Body>
      </Scroller>
    </>
  );
}

function AiringBlock({ segment: s, nowIso }: { segment: Segment; nowIso?: string }) {
  const a = s.airing;
  const tone = toneOf(a.showId);
  const height = ((s.end - s.start) / 60) * HOUR_PX;
  const width = 100 / s.lanes;
  const compact = height < 44;
  return (
    <Block
      to={showPath(a.showId)}
      $tone={tone}
      $live={isOnAir(a, nowIso)}
      title={`${a.show}${a.title ? ` — ${a.title}` : ''}\n${a.start}–${a.end}`}
      style={{
        top: (s.start / 60) * HOUR_PX + 1,
        height: height - 2,
        left: `calc(${s.lane * width}% + 2px)`,
        width: `calc(${width}% - 4px)`,
      }}
    >
      <Typography variant="pi" fontWeight="bold" textColor={`${tone}700`} ellipsis tag="div">
        {a.show}
        {compact ? ` · ${a.start}` : ''}
      </Typography>
      {!compact && a.title && (
        <Typography variant="pi" textColor={`${tone}700`} ellipsis tag="div">
          {a.title}
        </Typography>
      )}
      {!compact && (
        <Flex gap={2}>
          <Typography variant="pi" textColor={`${tone}600`}>
            {a.start} – {a.end}
          </Typography>
          <AudioState airing={a} />
        </Flex>
      )}
    </Block>
  );
}

// ---- month view -----------------------------------------------------------------------

const MonthHead = styled.div`
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  border-bottom: 1px solid ${({ theme }) => theme.colors.neutral150};
  & > * {
    padding: ${({ theme }) => theme.spaces[2]};
    text-align: center;
  }
`;

const MonthBody = styled.div<{ $weeks: number }>`
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  grid-template-rows: repeat(${({ $weeks }) => $weeks}, minmax(0, 1fr));
  height: calc(100% - 3.7rem);
`;

const DayCell = styled.div<{ $out: boolean; $today: boolean }>`
  min-height: 0;
  overflow: hidden;
  padding: ${({ theme }) => theme.spaces[2]};
  border-right: 1px solid ${({ theme }) => theme.colors.neutral150};
  border-bottom: 1px solid ${({ theme }) => theme.colors.neutral150};
  background: ${({ theme, $out }) => ($out ? theme.colors.neutral100 : 'transparent')};
  box-shadow: ${({ theme, $today }) => ($today ? `inset 0 0 0 2px ${theme.colors.primary500}` : 'none')};
  cursor: pointer;
  &:nth-child(7n) {
    border-right: 0;
  }
`;

const Chip = styled(RouterLink)<{ $tone: Tone }>`
  display: flex;
  gap: 0.4rem;
  align-items: center;
  margin-top: 2px;
  padding: 0 0.4rem;
  border-radius: 0.4rem;
  text-decoration: none;
  white-space: nowrap;
  overflow: hidden;
  background: ${({ theme, $tone }) => theme.colors[`${$tone}100`]};
  &::before {
    content: '';
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: ${({ theme, $tone }) => theme.colors[`${$tone}500`]};
  }
`;

const MAX_CHIPS = 3;

function MonthGrid({
  days,
  month,
  airings,
  today,
  openWeek,
}: {
  days: Array<string>;
  month: string;
  airings: Array<CalendarAiring>;
  today: string;
  openWeek: (date: string) => void;
}) {
  const byDay = useMemo(() => {
    const m = new Map<string, Array<CalendarAiring>>();
    for (const a of airings) m.set(a.date, [...(m.get(a.date) ?? []), a]);
    return m;
  }, [airings]);

  return (
    <>
      <MonthHead>
        {days.slice(0, 7).map((d) => (
          <Typography key={d} variant="sigma" textColor="neutral600">
            {fmt(d, { weekday: 'short' })}
          </Typography>
        ))}
      </MonthHead>
      <MonthBody $weeks={days.length / 7}>
        {days.map((d) => {
          const items = byDay.get(d) ?? [];
          return (
            <DayCell key={d} $out={d.slice(0, 7) !== month} $today={d === today} onClick={() => openWeek(d)}>
              <Typography
                variant="omega"
                fontWeight={d === today ? 'bold' : undefined}
                textColor={d === today ? 'primary600' : d.slice(0, 7) !== month ? 'neutral500' : 'neutral800'}
              >
                {Number(d.slice(8))}
              </Typography>
              {items.slice(0, MAX_CHIPS).map((a) => {
                const tone = toneOf(a.showId);
                return (
                  <Chip
                    key={`${a.showId}-${a.date}`}
                    to={showPath(a.showId)}
                    $tone={tone}
                    title={`${a.show} ${a.start}–${a.end}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Typography variant="pi" textColor={`${tone}700`} ellipsis>
                      {a.start} {a.show}
                    </Typography>
                  </Chip>
                );
              })}
              {items.length > MAX_CHIPS && (
                <Typography variant="pi" textColor="neutral600">
                  +{items.length - MAX_CHIPS} more
                </Typography>
              )}
            </DayCell>
          );
        })}
      </MonthBody>
    </>
  );
}

