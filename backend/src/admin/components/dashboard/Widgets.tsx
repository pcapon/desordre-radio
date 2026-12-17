/**
 * Admin home widgets (registered in src/admin/app.tsx). Data comes from
 * `GET /azuracast/dashboard` and `/azuracast/now-playing`
 * (src/azuracast/dashboard-route.ts), shared and polled by `data.tsx`.
 * Strapi gives each widget a 261 px high scrolling box; `columnWidth` is its
 * width out of 12 (resizable on the home page).
 */
import type { ReactNode } from 'react';
import styled from 'styled-components';
import { Box, Flex, Typography } from '@strapi/design-system';
import { Widget } from '@strapi/strapi/admin';
import { addDays } from '../../../azuracast/schedule';
import {
  AdminLink,
  dayLabel,
  groupBy,
  instantLabel,
  Mark,
  Muted,
  replayPath,
  showPath,
  useDashboard,
  useNowPlaying,
  type AiringView,
  type Dashboard,
} from './data';

type WidgetProps = { columnWidth?: number };

/** Loading / error states shared by the dashboard widgets; `render` gets the data. */
function DashboardWidget({ render }: { render: (d: Dashboard) => ReactNode }) {
  const { data, error, loading } = useDashboard();
  if (!data) return loading ? <Widget.Loading /> : <Widget.Error>{error}</Widget.Error>;
  return (
    <Flex direction="column" alignItems="stretch" gap={2} width="100%">
      {error && <Typography variant="pi" textColor="warning600">Not refreshed: {error}</Typography>}
      {render(data)}
    </Flex>
  );
}

const Pill = styled.span<{ $tone: 'danger' | 'warning' | 'neutral' | 'success' | 'primary' }>`
  display: inline-block;
  padding: 0 ${({ theme }) => theme.spaces[2]};
  border-radius: ${({ theme }) => theme.borderRadius};
  font-size: 1.1rem;
  line-height: 1.8rem;
  font-weight: 600;
  color: ${({ theme, $tone }) => theme.colors[`${$tone}700`]};
  background: ${({ theme, $tone }) => theme.colors[`${$tone}100`]};
  white-space: nowrap;
`;

const Row = ({ children }: { children: ReactNode }) => (
  <Flex gap={2} alignItems="baseline" wrap="wrap">
    {children}
  </Flex>
);

const time = (a: Pick<AiringView, 'start' | 'end'>) => `${a.start}–${a.end}`;

// ---- on air ---------------------------------------------------------------------------

export function OnAirWidget() {
  const { data, error, loading } = useNowPlaying();
  if (!data) return loading ? <Widget.Loading /> : <Widget.Error>{error}</Widget.Error>;
  if (!data.enabled) return <Widget.NoData>AzuraCast is not configured (AZURACAST_* variables).</Widget.NoData>;

  return (
    <Flex gap={4} alignItems="flex-start" width="100%">
      {data.art && (
        // AzuraCast builds art URLs from its "Site Base URL": hidden if the browser can't reach it.
        <img
          src={data.art}
          alt=""
          width={88}
          height={88}
          style={{ borderRadius: 4, objectFit: 'cover', flexShrink: 0 }}
          onError={(e) => (e.currentTarget.style.display = 'none')}
        />
      )}
      <Flex direction="column" alignItems="flex-start" gap={2}>
        <Row>
          {data.online === false ? (
            <Pill $tone="danger">Off air</Pill>
          ) : data.live ? (
            <Pill $tone="danger">● Live · {data.live}</Pill>
          ) : (
            <Pill $tone="neutral">AutoDJ</Pill>
          )}
          {data.listeners !== null && (
            <Muted>
              {data.listeners} listener{data.listeners === 1 ? '' : 's'}
            </Muted>
          )}
        </Row>
        <Typography variant="delta" tag="p">
          {data.song ?? '—'}
        </Typography>
        {data.show ? (
          <AdminLink to={showPath(data.show.documentId)}>{data.show.title}</AdminLink>
        ) : (
          data.playlist && <Muted>Playlist: {data.playlist}</Muted>
        )}
        {data.next && (
          <Muted>
            Next: {data.next.song ?? '—'}
            {data.next.playlist ? ` (${data.next.playlist})` : ''}
          </Muted>
        )}
        {error && <Typography variant="pi" textColor="warning600">Not refreshed: {error}</Typography>}
      </Flex>
    </Flex>
  );
}

// ---- week calendar --------------------------------------------------------------------

const WeekGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: ${({ theme }) => theme.spaces[1]};
  width: 100%;
`;

const Chip = styled.div`
  padding: ${({ theme }) => `${theme.spaces[1]} ${theme.spaces[2]}`};
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme }) => theme.colors.primary100};
  overflow: hidden;
`;

const DayHeader = ({ date, today }: { date: string; today: string }) => (
  <Typography variant="sigma" textColor={date === today ? 'primary600' : 'neutral600'}>
    {date === today ? 'Today' : dayLabel(date)}
  </Typography>
);

export function WeekCalendarWidget({ columnWidth = 6 }: WidgetProps) {
  return (
    <DashboardWidget
      render={(d) => {
        const days = Array.from({ length: d.week.days }, (_, i) => addDays(d.week.from, i));
        const byDay = new Map(groupBy(d.week.airings, (a) => a.date));
        const chip = (a: AiringView) => (
          <Chip key={`${a.showId}-${a.date}`} title={a.title ?? undefined}>
            <Typography variant="pi" textColor="neutral600" tag="div">
              {time(a)} {a.hasAudio && '♪'}
            </Typography>
            <AdminLink to={showPath(a.showId)}>{a.show}</AdminLink>
          </Chip>
        );

        if (columnWidth >= 8) {
          return (
            <WeekGrid>
              {days.map((date) => (
                <Flex key={date} direction="column" alignItems="stretch" gap={1}>
                  <DayHeader date={date} today={d.today} />
                  {(byDay.get(date) ?? []).map(chip)}
                </Flex>
              ))}
            </WeekGrid>
          );
        }
        if (d.week.airings.length === 0) return <Muted>No airing in the next 7 days.</Muted>;
        return days
          .filter((date) => byDay.has(date))
          .map((date) => (
            <Flex key={date} direction="column" alignItems="stretch" gap={1}>
              <DayHeader date={date} today={d.today} />
              {(byDay.get(date) ?? []).map((a) => (
                <Row key={`${a.showId}-${a.date}`}>
                  <Muted>{time(a)}</Muted>
                  <AdminLink to={showPath(a.showId)}>{a.show}</AdminLink>
                  {a.title && <Muted>{a.title}</Muted>}
                  {a.hasAudio && <Muted>♪</Muted>}
                </Row>
              ))}
            </Flex>
          ));
      }}
    />
  );
}

// ---- schedule gaps --------------------------------------------------------------------

const duration = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`;
};

export function ScheduleGapsWidget() {
  return (
    <DashboardWidget
      render={(d) =>
        d.gaps.length === 0 ? (
          <Muted>A show covers every hour of the next 7 days.</Muted>
        ) : (
          <>
            <Muted>No show scheduled (the autoDJ plays), 1 h or more, next 7 days:</Muted>
            {groupBy(d.gaps, (g) => g.from.date).map(([date, gaps]) => (
              <Flex key={date} direction="column" alignItems="stretch" gap={1}>
                <DayHeader date={date} today={d.today} />
                {gaps.map((g) => (
                  <Row key={g.startAt}>
                    <Typography variant="omega">
                      {g.from.time} → {g.to.date === g.from.date ? g.to.time : `${dayLabel(g.to.date)} ${g.to.time}`}
                    </Typography>
                    <Muted>{duration(g.minutes)}</Muted>
                  </Row>
                ))}
              </Flex>
            ))}
          </>
        )
      }
    />
  );
}

// ---- shows running out ----------------------------------------------------------------

export function RunningOutWidget() {
  return (
    <DashboardWidget
      render={(d) => {
        const dated = d.runningOut.flatMap((r) =>
          r.lastDate !== null && r.daysLeft !== null ? [{ ...r, lastDate: r.lastDate, daysLeft: r.daysLeft }] : [],
        );
        const undated = d.runningOut.filter((r) => r.lastDate === null);
        if (d.runningOut.length === 0) return <Muted>Every show has dates beyond the next 14 days.</Muted>;
        return (
          <>
            {dated.map((r) => (
              <Row key={r.showId}>
                <AdminLink to={showPath(r.showId)}>{r.show}</AdminLink>
                {r.daysLeft < 0 ? (
                  <Pill $tone="danger">ended {-r.daysLeft} d ago</Pill>
                ) : (
                  <Pill $tone="warning">{r.daysLeft === 0 ? 'last airing today' : `last in ${r.daysLeft} d`}</Pill>
                )}
                <Muted>{dayLabel(r.lastDate)}</Muted>
              </Row>
            ))}
            {undated.length > 0 && (
              <Box paddingTop={1}>
                <Muted>No dates: </Muted>
                {undated.map((r, i) => (
                  <span key={r.showId}>
                    {i > 0 && <Muted>, </Muted>}
                    <AdminLink to={showPath(r.showId)}>{r.show}</AdminLink>
                  </span>
                ))}
              </Box>
            )}
          </>
        );
      }}
    />
  );
}

// ---- airings missing audio ------------------------------------------------------------

export function MissingAudioWidget() {
  return (
    <DashboardWidget
      render={(d) =>
        d.missingAudio.length === 0 ? (
          <Muted>Every airing of the next 7 days has its audio (shows that use airing audio).</Muted>
        ) : (
          <>
            <Muted>Upload from the show's Upcoming airings list:</Muted>
            {d.missingAudio.map((a) => (
              <Row key={`${a.showId}-${a.date}`}>
                <Typography variant="omega" textColor={a.date === d.today ? 'danger600' : 'neutral800'}>
                  {a.date === d.today ? 'Today' : dayLabel(a.date)} {a.start}
                </Typography>
                <AdminLink to={showPath(a.showId)}>{a.show}</AdminLink>
                {a.title && <Muted>{a.title}</Muted>}
              </Row>
            ))}
          </>
        )
      }
    />
  );
}

// ---- replays to finish ----------------------------------------------------------------

const MAX_REPLAYS = 30;

export function ReplaysToFinishWidget() {
  return (
    <DashboardWidget
      render={(d) =>
        d.replaysToFinish.length === 0 ? (
          <Muted>Every replay is published with its SoundCloud link.</Muted>
        ) : (
          <>
            {d.replaysToFinish.slice(0, MAX_REPLAYS).map((r) => (
            <Row key={r.documentId}>
              <AdminLink to={replayPath(r.documentId)}>{r.title}</AdminLink>
              {r.airedAt && <Muted>{instantLabel(r.airedAt, d.timeZone)}</Muted>}
              {!r.hasSoundcloud && <Pill $tone="danger">no SoundCloud URL</Pill>}
              {!r.published && <Pill $tone="warning">draft</Pill>}
            </Row>
            ))}
            {d.replaysToFinish.length > MAX_REPLAYS && <Muted>…and {d.replaysToFinish.length - MAX_REPLAYS} older ones.</Muted>}
          </>
        )
      }
    />
  );
}

// ---- recently aired -------------------------------------------------------------------

const Table = styled.table`
  width: 100%;
  border-collapse: collapse;
  td,
  th {
    padding: ${({ theme }) => `${theme.spaces[1]} ${theme.spaces[2]}`};
    text-align: left;
    vertical-align: baseline;
  }
  th:nth-child(n + 3),
  td:nth-child(n + 3) {
    text-align: center;
    width: 1%;
  }
  tr + tr {
    border-top: 1px solid ${({ theme }) => theme.colors.neutral150};
  }
`;

export function RecentAiringsWidget() {
  return (
    <DashboardWidget
      render={(d) =>
        d.recent.length === 0 ? (
          <Muted>Nothing aired in the last 7 days.</Muted>
        ) : (
          <Table>
            <thead>
              <tr>
                {['Aired', 'Show', 'Audio', 'Rediff.', 'Replay'].map((h) => (
                  <th key={h}>
                    <Typography variant="sigma" textColor="neutral600">
                      {h}
                    </Typography>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.recent.map((a) => (
                <tr key={`${a.showId}-${a.date}`}>
                  <td>
                    <Muted>
                      {dayLabel(a.date)} {a.start}
                    </Muted>
                  </td>
                  <td>
                    <AdminLink to={showPath(a.showId)}>{a.show}</AdminLink>
                  </td>
                  <td>{a.usesAudio ? <Mark ok={a.hasAudio} label="Audio" /> : <Muted>–</Muted>}</td>
                  <td>{a.usesAudio ? <Mark ok={a.inRediffusions} label="In Rediffusions" /> : <Muted>–</Muted>}</td>
                  <td>
                    {a.replay ? (
                      <AdminLink to={replayPath(a.replay.documentId)}>{a.replay.published ? '✓' : 'draft'}</AdminLink>
                    ) : (
                      <Mark ok={false} label="Replay" />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )
      }
    />
  );
}

// ---- AzuraCast sync health ------------------------------------------------------------

function Check({ ok, label, children }: { ok: boolean | null; label: string; children?: ReactNode }) {
  return (
    <Flex direction="column" alignItems="stretch" gap={1}>
      <Row>
        <Mark ok={ok} label={label} />
        <Typography variant="omega">{label}</Typography>
      </Row>
      {children && <Box paddingLeft={5}>{children}</Box>}
    </Flex>
  );
}

const ShowList = ({ shows }: { shows: Array<{ showId: string; show: string; note?: string }> }) => (
  <Flex direction="column" alignItems="flex-start" gap={1}>
    {shows.map((s) => (
      <Row key={s.showId}>
        <AdminLink to={showPath(s.showId)}>{s.show}</AdminLink>
        {s.note && <Muted>{s.note}</Muted>}
      </Row>
    ))}
  </Flex>
);

export function SyncHealthWidget() {
  return (
    <DashboardWidget
      render={({ health: h }) => {
        if (!h.enabled) {
          return <Muted>Sync off: set AZURACAST_API_URL, AZURACAST_STATION and AZURACAST_API_KEY.</Muted>;
        }
        return (
          <>
            <Check ok={h.reachable} label={h.reachable ? `AzuraCast reachable (${h.latencyMs} ms)` : 'AzuraCast unreachable'}>
              {h.error && <Typography variant="pi" textColor="danger600">{h.error}</Typography>}
            </Check>
            <Check ok={h.unlinked.length === 0} label="Every show is linked to a playlist">
              {h.unlinked.length > 0 && <ShowList shows={h.unlinked} />}
            </Check>
            <Check
              ok={h.reachable ? h.missingPlaylists.length === 0 : null}
              label="No linked playlist was deleted in AzuraCast"
            >
              {h.missingPlaylists.length > 0 && (
                <ShowList shows={h.missingPlaylists.map((s) => ({ ...s, note: `playlist #${s.playlistId}: clear the show's playlist ID and save (or restart Strapi)` }))} />
              )}
            </Check>
            <Check ok={h.reachable ? h.drifted.length === 0 : null} label="Playlist names match show titles">
              {h.drifted.length > 0 && (
                <ShowList shows={h.drifted.map((s) => ({ ...s, note: `playlist "${s.playlist}"` }))} />
              )}
            </Check>
            <Check ok={h.rediffusions} label='"Rediffusions" playlist exists'>
              {h.rediffusions === false && <Muted>Created by the airing audio cron on the next past airing with audio.</Muted>}
            </Check>
          </>
        );
      }}
    />
  );
}
