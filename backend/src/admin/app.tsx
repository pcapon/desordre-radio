import type { ComponentType } from 'react';
import type { StrapiApp } from '@strapi/strapi/admin';

// Custom field inputs receive the field props from the content-manager;
// Strapi types the lazy component as prop-less, hence the cast.
const lazyInput = (load: () => Promise<{ default: unknown }>) => async () =>
  ({ default: (await load()).default as ComponentType });

/**
 * Admin customisations for show scheduling (server side and labels/layout:
 * src/azuracast/admin-layout.ts).
 */
export default {
  config: {
    locales: [],
  },
  register(app: StrapiApp) {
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
};
