import { createServerFn } from '@tanstack/react-start'
import { sdk } from '@/data/strapi-sdk'
import { nextDay, stationTimeToDate } from '@/lib/format'
import type {
  TReplay,
  TStrapiResponseCollection,
  TStrapiResponseSingle,
} from '@/types/strapi'

const PAGE_SIZE = 9

const replays = sdk.collection('replays')

const REPLAY_POPULATE = ['cover', 'show', 'show.cover']
const REPLAY_DETAIL_POPULATE = [
  'cover',
  'show',
  'show.cover',
  'blocks.file',
  'blocks.files',
]

/** Assumed length of a replay with no duration, for "on air at" searches. */
const DEFAULT_DURATION_S = 2 * 3600
/** A replay starting this soon after the searched time still matches. */
const EARLY_START_MS = 15 * 60 * 1000

type ReplaysQuery = {
  page?: number
  query?: string
  show?: string
  /** Air day, "YYYY-MM-DD" in the station time zone. */
  date?: string
  /** Air time, "HH:MM" in the station time zone; only used with `date`. */
  time?: string
}

const getReplays = async ({ page, query, show, date, time }: ReplaysQuery) => {
  const filterConditions: Array<Record<string, unknown>> = []

  if (query) {
    filterConditions.push({
      $or: [
        { title: { $containsi: query } },
        { description: { $containsi: query } },
      ],
    })
  }

  if (show) {
    filterConditions.push({ show: { slug: { $eq: show } } })
  }

  if (date) {
    filterConditions.push({
      airedAt: {
        $gte: stationTimeToDate(date).toISOString(),
        $lt: stationTimeToDate(nextDay(date)).toISOString(),
      },
    })
  }

  const filters =
    filterConditions.length === 0
      ? undefined
      : filterConditions.length === 1
        ? filterConditions[0]
        : { $and: filterConditions }

  if (date && time) return onAirAt(filters, stationTimeToDate(date, time))

  return replays.find({
    sort: ['airedAt:desc', 'createdAt:desc'],
    pagination: { page: page || 1, pageSize: PAGE_SIZE },
    populate: REPLAY_POPULATE,
    filters,
  }) as Promise<TStrapiResponseCollection<TReplay>>
}

/**
 * Replays of one day that were on air at `at`. Strapi can't filter on
 * airedAt + duration, so the day's replays (a handful) are fetched and
 * narrowed here, unpaginated.
 */
const onAirAt = async (
  filters: Record<string, unknown> | undefined,
  at: Date,
): Promise<TStrapiResponseCollection<TReplay>> => {
  const res = (await replays.find({
    sort: ['airedAt:asc'],
    pagination: { page: 1, pageSize: 100 },
    populate: REPLAY_POPULATE,
    filters,
  })) as TStrapiResponseCollection<TReplay>
  const t = at.getTime()
  const data = (res.data ?? []).filter((replay) => {
    if (!replay.airedAt) return false
    const start = new Date(replay.airedAt).getTime()
    const end = start + (replay.duration || DEFAULT_DURATION_S) * 1000
    return start - EARLY_START_MS <= t && t < end
  })
  return {
    ...res,
    data,
    meta: {
      pagination: { page: 1, pageSize: data.length, pageCount: 1, total: data.length },
    },
  }
}

const getReplayBySlug = async (slug: string) => {
  return replays.find({
    filters: { slug: { $eq: slug } },
    populate: REPLAY_DETAIL_POPULATE,
  }) as Promise<TStrapiResponseCollection<TReplay>>
}

export const getReplaysData = createServerFn({ method: 'GET' })
  .validator((input?: ReplaysQuery) => input)
  .handler(async ({ data }): Promise<TStrapiResponseCollection<TReplay>> => {
    return getReplays(data ?? {})
  })

export const getReplayBySlugData = createServerFn({ method: 'GET' })
  .validator((slug: string) => slug)
  .handler(
    async ({ data: slug }): Promise<TStrapiResponseCollection<TReplay>> => {
      return getReplayBySlug(slug)
    },
  )

export const getLatestReplaysData = createServerFn({ method: 'GET' })
  .validator((limit?: number) => limit)
  .handler(async ({ data: limit }): Promise<TStrapiResponseCollection<TReplay>> => {
    return replays.find({
      sort: ['airedAt:desc', 'createdAt:desc'],
      pagination: { page: 1, pageSize: limit ?? 4 },
      populate: REPLAY_POPULATE,
    }) as Promise<TStrapiResponseCollection<TReplay>>
  })

export type { TStrapiResponseSingle }
