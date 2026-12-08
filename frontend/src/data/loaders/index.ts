import {
  getArticlesData,
  getArticleByIdData,
  getArticleBySlugData,
} from './articles'
import {
  getReplaysData,
  getReplayBySlugData,
  getLatestReplaysData,
} from './replays'
import { getShowsData, getShowBySlugData } from './shows'
import { getScheduleData } from './schedule'

/**
 * Strapi API - Server functions for fetching data from Strapi.
 *
 * Usage in route loaders:
 * ```ts
 * import { strapiApi } from "@/data/loaders";
 *
 * export const Route = createFileRoute("/replays")({
 *   loader: async () => {
 *     const { data } = await strapiApi.replays.getReplaysData({ data: {} });
 *     return data;
 *   },
 * });
 * ```
 */
export const strapiApi = {
  articles: {
    getArticlesData,
    getArticleByIdData,
    getArticleBySlugData,
  },
  replays: {
    getReplaysData,
    getReplayBySlugData,
    getLatestReplaysData,
  },
  shows: {
    getShowsData,
    getShowBySlugData,
  },
  schedule: {
    getScheduleData,
  },
}
