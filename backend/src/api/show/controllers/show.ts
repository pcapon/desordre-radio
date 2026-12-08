import { factories } from '@strapi/strapi';

type Doc = { schedule?: { dates?: Array<Record<string, unknown>> } | null };

/** The public API doesn't expose airing audio (AzuraCast IDs and file names of unaired shows). */
function withoutAudio<T>(doc: T): T {
  const schedule = (doc as Doc)?.schedule;
  if (!schedule?.dates) return doc;
  return { ...doc, schedule: { ...schedule, dates: schedule.dates.map(({ media: _media, ...a }) => a) } };
}

export default factories.createCoreController('api::show.show', () => ({
  async find(ctx) {
    const res = await super.find(ctx);
    return { ...res, data: res.data.map(withoutAudio) };
  },
  async findOne(ctx) {
    const res = await super.findOne(ctx);
    return res?.data ? { ...res, data: withoutAudio(res.data) } : res;
  },
}));
