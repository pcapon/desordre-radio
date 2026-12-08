import { Box, Flex, Typography } from '@strapi/design-system';
import { useForm } from '@strapi/strapi/admin';
import type { PanelComponent } from '@strapi/content-manager/strapi-admin';
import { toCalendar, type Airing } from '../../azuracast/schedule';

const pad = (n: number) => String(n).padStart(2, '0');
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const asDate = (date: string) => new Date(`${date}T12:00:00Z`);
const monthTitle = (date: string) =>
  asDate(date).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLabel = (date: string) =>
  asDate(date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Upcoming airings grouped by month ("2026-12" → airings). */
function byMonth(airings: Array<Airing>) {
  const groups = new Map<string, Array<Airing>>();
  for (const a of airings) {
    const key = a.date.slice(0, 7);
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  return [...groups.entries()];
}

/**
 * Edit-view side panel on shows: every upcoming air date, read live from the
 * form (so it follows calendar clicks before saving), grouped by month; ♪ =
 * the airing has its audio.
 */
export const UpcomingAiringsPanel: PanelComponent = ({ model, document }) => {
  // Live form value when the panel is inside the edit form, else the saved one.
  const live = useForm('UpcomingAiringsPanel', (s) => (s.values as Record<string, unknown>).schedule, false);
  if (model !== 'api::show.show') return null;

  const saved = toCalendar(document?.schedule);
  const current = live === undefined ? saved : toCalendar(live);
  const today = localToday();
  const upcoming = current.dates.filter((a) => a.date >= today);
  const unsaved = JSON.stringify(current.dates) !== JSON.stringify(saved.dates);

  return {
    title: `Upcoming airings (${upcoming.length})`,
    content: (
      <Flex direction="column" alignItems="stretch" gap={3} width="100%">
        {unsaved && (
          <Typography variant="pi" textColor="warning600">
            Unsaved changes: save to push them to AzuraCast.
          </Typography>
        )}
        {upcoming.length === 0 ? (
          <Typography variant="pi" textColor="neutral600">
            None planned. Pick dates on the calendar and save.
          </Typography>
        ) : (
          <Box style={{ maxHeight: 420, overflowY: 'auto' }}>
            <Flex direction="column" alignItems="stretch" gap={3}>
              {byMonth(upcoming).map(([month, airings]) => (
                <Flex key={month} direction="column" alignItems="stretch" gap={1}>
                  <Typography variant="sigma" textColor="neutral600">
                    {monthTitle(`${month}-01`)}
                  </Typography>
                  {airings.map((a) => (
                    <Flex key={a.date} justifyContent="space-between" gap={2}>
                      <Typography variant="omega" fontWeight="semiBold">
                        {dayLabel(a.date)}
                      </Typography>
                      <Typography variant="omega" textColor="neutral600">
                        {a.start}–{a.end}
                        <span title={a.media ? `Audio: ${a.media.name}` : 'No audio'} style={{ display: 'inline-block', width: '1.5em', textAlign: 'right' }}>
                          {a.media ? '♪' : ''}
                        </span>
                      </Typography>
                    </Flex>
                  ))}
                </Flex>
              ))}
            </Flex>
          </Box>
        )}
      </Flex>
    ),
  };
};
