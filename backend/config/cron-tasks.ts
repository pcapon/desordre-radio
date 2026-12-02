import type { Core } from '@strapi/strapi';
import { createAiringDrafts } from '../src/azuracast/episodes';
import { refreshSchedules } from '../src/azuracast/shows';

const safely =
  (name: string, job: (strapi: Core.Strapi) => Promise<void>) =>
  async ({ strapi }: { strapi: Core.Strapi }) => {
    try {
      await job(strapi);
    } catch (err) {
      strapi.log.warn(`azuracast: ${name} failed: ${err}`);
    }
  };

export default {
  // While a show's scheduled playlist is on air, make sure it has a draft episode.
  azuracastAiringDrafts: {
    task: safely('airing drafts', createAiringDrafts),
    options: { rule: '*/5 * * * *' },
  },
  // Show air dates are written to AzuraCast as dated items from yesterday on:
  // drop the past ones every night.
  azuracastScheduleRefresh: {
    task: safely('schedule refresh', refreshSchedules),
    options: { rule: '0 4 * * *' },
  },
};
