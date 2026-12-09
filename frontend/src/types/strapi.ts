/**
 * Strapi type definitions
 * These types match the Strapi Cloud Template Blog schema
 */

import type { Block } from '@/components/blocks'

// Base image type from Strapi media library
export type TImage = {
  id: number
  documentId: string
  alternativeText: string | null
  url: string
}

// Author content type
export type TAuthor = {
  id: number
  documentId: string
  name: string
  email?: string
  createdAt: string
  updatedAt: string
  publishedAt: string
}

// Category content type
export type TCategory = {
  id: number
  documentId: string
  name: string
  slug: string
  description?: string
  createdAt: string
  updatedAt: string
  publishedAt: string
}

// Article content type
export type TArticle = {
  id: number
  documentId: string
  title: string
  description: string
  slug: string
  cover?: TImage
  author?: TAuthor
  category?: TCategory
  blocks?: Array<Block>
  createdAt: string
  updatedAt: string
  publishedAt: string
}

// Radio show content type (a recurring program)
export type TShow = {
  id: number
  documentId: string
  title: string
  slug: string
  description?: string
  host?: string
  /** Air dates picked in Strapi (pushed to AzuraCast) and the patterns used to fill them. */
  schedule?: TShowSchedule | null
  /** Upcoming airings computed by Strapi from the air dates (ISO instants). */
  airings?: Array<TAiring> | null
  cover?: TImage
  /** AzuraCast playlist name, kept equal to the title by Strapi (matched case-insensitively). */
  azuracastPlaylist?: string
  /** AzuraCast playlist ID: the actual link, managed by Strapi. */
  azuracastPlaylistId?: number | null
  replays?: Array<TReplay>
  /** Computed by the shows loader: latest replay air date. */
  lastAiredAt?: string
  /** Computed by the shows loader: number of published replays. */
  replayCount?: number
  createdAt: string
  updatedAt: string
  publishedAt: string
}

/** A show's `schedule` (Strapi custom field). Dates/times are station-local. */
export type TShowSchedule = {
  dates?: Array<{ date: string; start: string; end: string }>
  /** Patterns applied in the admin to fill the dates: the show's regular slot. */
  rules?: Array<TSlot>
}

/** A pattern of air dates. Times are "HH:MM", dates "YYYY-MM-DD". */
export type TSlot = {
  repeat: 'weekly' | 'monthly'
  /** ISO weekdays, 1 = Monday … 7 = Sunday. */
  days: Array<number>
  /** Weeks of the month 1–4, -1 = last. */
  weeks?: Array<number>
  everyMonths?: number
  startDate?: string
  endDate?: string
  startTime: string
  endTime: string
}

/** One concrete airing of a show (ISO instants). */
export type TAiring = {
  start: string
  end: string
  /** The airing as entered (station-local), with its optional title and image. */
  local?: {
    date: string
    start: string
    end: string
    title?: string
    image?: { id: number; url: string; name?: string }
  }
}

// Replay content type (an on-demand recording of a past airing)
export type TReplay = {
  id: number
  documentId: string
  title: string
  slug: string
  description?: string
  /** SoundCloud track URL; replays play through the SoundCloud widget. */
  soundcloudUrl: string
  /** Duration in seconds. */
  duration?: number
  /** When the replay originally aired (ISO date). */
  airedAt?: string
  cover?: TImage
  show?: TShow
  blocks?: Array<Block>
  createdAt: string
  updatedAt: string
  publishedAt: string
}

/** An upcoming (or current) slot from AzuraCast's station schedule. */
export type TScheduleSlot = {
  type: 'playlist' | 'streamer'
  /** Playlist or streamer name, matched against Show.azuracastPlaylist. */
  name: string
  start: string
  end: string
  isNow: boolean
}

// Strapi response wrappers
export type TStrapiResponseSingle<T> = {
  data: T
  meta?: {
    pagination?: TStrapiPagination
  }
}

export type TStrapiResponseCollection<T> = {
  data: Array<T>
  meta?: {
    pagination?: TStrapiPagination
  }
}

export type TStrapiPagination = {
  page: number
  pageSize: number
  pageCount: number
  total: number
}

export type TStrapiError = {
  status: number
  name: string
  message: string
  details?: Record<string, Array<string>>
}

export type TStrapiResponse<T = null> = {
  data?: T
  error?: TStrapiError
  meta?: {
    pagination?: TStrapiPagination
  }
}
