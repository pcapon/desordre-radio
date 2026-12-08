import type { Core } from '@strapi/strapi';
import { createAiringDrafts } from '../src/azuracast/replays';
import { cleanupAiringMedia, syncAllShowsMedia } from '../src/azuracast/media';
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
  // While a show's scheduled playlist is on air, make sure it has a draft replay.
  azuracastAiringDrafts: {
    task: safely('replay drafts', createAiringDrafts),
    options: { rule: '*/5 * * * *' },
  },
  // Each show playlist holds the audio of its airing on air or next: switch
  // to the following file once an airing ends.
  azuracastAiringMedia: {
    task: safely('airing audio sync', syncAllShowsMedia),
    options: { rule: '*/5 * * * *' },
  },
  // Delete airing files no upcoming airing uses (past, replaced, abandoned).
  azuracastAiringMediaCleanup: {
    task: safely('airing audio cleanup', cleanupAiringMedia),
    options: { rule: '30 4 * * *' },
  },
  // Show air dates are written to AzuraCast as dated items from yesterday on:
  // drop the past ones every night.
  azuracastScheduleRefresh: {
    task: safely('schedule refresh', refreshSchedules),
    options: { rule: '0 4 * * *' },
  },
};
