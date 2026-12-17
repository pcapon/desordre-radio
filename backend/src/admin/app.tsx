import type { ComponentType } from 'react';
import type { StrapiApp } from '@strapi/strapi/admin';
import type { WidgetArgs } from '@strapi/strapi/admin';
import type { PanelComponent } from '@strapi/content-manager/strapi-admin';
import { Calendar, Clock, ClockCounterClockwise, Headphones, Microphone, MusicNotes, Server, WarningCircle } from '@strapi/icons';
import { UpcomingAiringsPanel } from './components/UpcomingAiringsPanel';

// Custom field inputs receive the field props from the content-manager;
// Strapi types the lazy component as prop-less, hence the cast.
const lazyInput = (load: () => Promise<{ default: unknown }>) => async () =>
  ({ default: (await load()).default as ComponentType });

const REPLAYS = '/content-manager/collection-types/api::replay.replay';
const readShows = [{ action: 'plugin::content-manager.explorer.read', subject: 'api::show.show' }];
const readReplays = [{ action: 'plugin::content-manager.explorer.read', subject: 'api::replay.replay' }];
const widget = (name: keyof typeof import('./components/dashboard/Widgets')) => async () =>
  (await import('./components/dashboard/Widgets'))[name] as ComponentType;
type MenuComponent = Parameters<StrapiApp['addMenuLink']>[0]['Component'];
const message = (id: string, defaultMessage: string) => ({ id: `dashboard.${id}`, defaultMessage });

/**
 * Admin home widgets: the radio's week and what is left to do (data from
 * src/azuracast/dashboard-route.ts). Shown before Strapi's own widgets.
 */
const dashboardWidgets = (widgets: Array<WidgetArgs>): Array<WidgetArgs> => [
  { id: 'on-air', icon: Microphone, title: message('on-air', 'On air now'), component: widget('OnAirWidget'), permissions: readShows },
  {
    id: 'week',
    icon: Calendar,
    title: message('week', 'Next 7 days'),
    component: widget('WeekCalendarWidget'),
    link: { label: message('calendar', 'Open calendar'), href: '/radio-calendar' },
    permissions: readShows,
  },
  {
    id: 'missing-audio',
    icon: MusicNotes,
    title: message('missing-audio', 'Airings missing audio'),
    component: widget('MissingAudioWidget'),
    permissions: readShows,
  },
  {
    id: 'running-out',
    icon: WarningCircle,
    title: message('running-out', 'Shows running out of dates'),
    component: widget('RunningOutWidget'),
    permissions: readShows,
  },
  {
    id: 'replays-to-finish',
    icon: Headphones,
    title: message('replays-to-finish', 'Replays to finish'),
    component: widget('ReplaysToFinishWidget'),
    link: { label: message('replays', 'Replays'), href: REPLAYS },
    permissions: readReplays,
  },
  {
    id: 'recent',
    icon: ClockCounterClockwise,
    title: message('recent', 'Aired in the last 7 days'),
    component: widget('RecentAiringsWidget'),
    permissions: readShows,
  },
  { id: 'gaps', icon: Clock, title: message('gaps', 'Schedule gaps'), component: widget('ScheduleGapsWidget'), permissions: readShows },
  { id: 'sync-health', icon: Server, title: message('sync-health', 'AzuraCast sync'), component: widget('SyncHealthWidget'), permissions: readShows },
  ...widgets,
];

/**
 * Admin customisations for show scheduling (server side and labels/layout:
 * src/azuracast/admin-layout.ts).
 */
export default {
  config: {
    locales: [],
  },
  register(app: StrapiApp) {
    // Only register() gets the whole app; bootstrap() gets a few helpers.
    app.widgets.register(dashboardWidgets);
    // Full-page radio calendar (week/month), at /admin/radio-calendar.
    app.addMenuLink({
      to: 'radio-calendar',
      icon: Calendar,
      intlLabel: { id: 'calendar.menu', defaultMessage: 'Calendar' },
      // Strapi wants a function returning the dynamic import (typed as a lazy component).
      Component: (() => import('./pages/CalendarPage')) as unknown as MenuComponent,
      permissions: readShows,
      position: 2,
    });
    app.customFields.register([
      {
        name: 'airing-calendar',
        type: 'json',
        intlLabel: { id: 'schedule.airing-calendar.label', defaultMessage: 'Air dates' },
        intlDescription: {
          id: 'schedule.airing-calendar.description',
          defaultMessage: 'Pick the days a show airs on a calendar',
        },
        components: { Input: lazyInput(() => import('./components/AiringCalendarInput')) },
      },
    ]);
  },
  bootstrap(app: StrapiApp) {
    const contentManager = app.getPlugin('content-manager').apis as {
      addEditViewSidePanel: (panels: Array<PanelComponent>) => void;
    };
    contentManager.addEditViewSidePanel([UpcomingAiringsPanel]);
  },
};
