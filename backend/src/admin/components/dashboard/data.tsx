import { useEffect, useReducer, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import styled from 'styled-components';
import { Typography } from '@strapi/design-system';
import { getFetchClient } from '@strapi/strapi/admin';

/** Payload of `GET /azuracast/dashboard` (src/azuracast/dashboard-route.ts). */
export type AiringView = {
  showId: string;
  show: string;
  date: string;
  start: string;
  end: string;
  title: string | null;
  hasAudio: boolean;
  startAt: string;
  endAt: string;
};
type Local = { date: string; time: string };
type ShowRef = { showId: string; show: string };
export type Dashboard = {
  now: string;
  today: string;
  timeZone: string;
  week: { from: string; days: number; airings: Array<AiringView> };
  gaps: Array<{ startAt: string; endAt: string; from: Local; to: Local; minutes: number }>;
  runningOut: Array<ShowRef & { lastDate: string | null; daysLeft: number | null }>;
  missingAudio: Array<AiringView>;
  replaysToFinish: Array<{
    documentId: string;
    title: string;
    airedAt: string | null;
    show: string | null;
    published: boolean;
    hasSoundcloud: boolean;
  }>;
  recent: Array<AiringView & { usesAudio: boolean; inRediffusions: boolean | null; replay: { documentId: string; published: boolean } | null }>;
  health: {
    enabled: boolean;
    reachable: boolean;
    latencyMs: number | null;
    unlinked: Array<ShowRef>;
    missingPlaylists: Array<ShowRef & { playlistId: number }>;
    drifted: Array<ShowRef & { playlist: string }>;
    rediffusions: boolean | null;
    error: string | null;
  };
};

/** Payload of `GET /azuracast/now-playing`. */
export type NowPlaying =
  | { enabled: false }
  | {
      enabled: true;
      online: boolean | null;
      song: string | null;
      art: string | null;
      playlist: string | null;
      elapsed: number | null;
      duration: number | null;
      live: string | null;
      listeners: number | null;
      next: { song: string | null; playlist: string | null } | null;
      show: { documentId: string; title: string } | null;
    };

type State<T> = { data?: T; error?: string; loading: boolean };

const errorMessage = (err: unknown) => {
  const e = err as { response?: { data?: { error?: { message?: string } } }; message?: string };
  return e?.response?.data?.error?.message ?? e?.message ?? String(err);
};

/**
 * One request shared by every widget that reads `path`, polled every
 * `intervalMs` while at least one of them is mounted.
 */
function poller<T>(path: string, intervalMs: number) {
  let state: State<T> = { loading: true };
  const subscribers = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let inFlight = false;

  const load = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      const { data } = await getFetchClient().get<T>(path);
      state = { data, loading: false };
    } catch (err) {
      state = { data: state.data, error: errorMessage(err), loading: false };
    } finally {
      inFlight = false;
      subscribers.forEach((notify) => notify());
    }
  };

  return function usePolled(): State<T> {
    const [, rerender] = useReducer((n: number) => n + 1, 0);
    useEffect(() => {
      subscribers.add(rerender);
      if (subscribers.size === 1) {
        void load();
        timer = setInterval(load, intervalMs);
      }
      return () => {
        subscribers.delete(rerender);
        if (subscribers.size === 0) clearInterval(timer);
      };
    }, []);
    return state;
  };
}

export const useDashboard = poller<Dashboard>('/azuracast/dashboard', 60_000);
export const useNowPlaying = poller<NowPlaying>('/azuracast/now-playing', 15_000);

// ---- formatting ---------------------------------------------------------------------

const asDate = (date: string) => new Date(`${date}T12:00:00Z`);

/** "Thu 17 Dec" for a station-local "YYYY-MM-DD". */
export const dayLabel = (date: string) =>
  asDate(date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** "Thu 17 Dec, 21:00" for an instant, in the station's time zone. */
export const instantLabel = (iso: string, timeZone: string) =>
  new Date(iso).toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  });

export const showPath = (documentId: string) => `/content-manager/collection-types/api::show.show/${documentId}`;
export const replayPath = (documentId: string) => `/content-manager/collection-types/api::replay.replay/${documentId}`;

/** Group items by a key, keeping order ("2026-12-17" → airings). */
export function groupBy<T>(items: Array<T>, key: (item: T) => string): Array<[string, Array<T>]> {
  const groups = new Map<string, Array<T>>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups.entries()];
}

// ---- small UI pieces ----------------------------------------------------------------

const PlainLink = styled(RouterLink)`
  color: ${({ theme }) => theme.colors.primary600};
  text-decoration: none;
  &:hover {
    text-decoration: underline;
  }
`;

export const AdminLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <PlainLink to={to}>
    <Typography variant="omega" fontWeight="semiBold" textColor="primary600">
      {children}
    </Typography>
  </PlainLink>
);

/** ✓ / ✗ / ? with a tooltip. */
export const Mark = ({ ok, label }: { ok: boolean | null; label: string }) => (
  <Typography
    variant="omega"
    textColor={ok === null ? 'neutral500' : ok ? 'success600' : 'danger600'}
    title={`${label}: ${ok === null ? 'unknown' : ok ? 'yes' : 'no'}`}
    aria-label={`${label}: ${ok === null ? 'unknown' : ok ? 'yes' : 'no'}`}
  >
    {ok === null ? '?' : ok ? '✓' : '✗'}
  </Typography>
);

export const Muted = ({ children }: { children: ReactNode }) => (
  <Typography variant="pi" textColor="neutral600">
    {children}
  </Typography>
);
