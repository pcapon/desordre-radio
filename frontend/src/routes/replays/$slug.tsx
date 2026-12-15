import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { strapiApi } from '@/data/loaders'
import { SlicedImage } from '@/components/SlicedImage'
import { SoundCloudEmbed } from '@/components/SoundCloudEmbed'
import { BlockRenderer } from '@/components/blocks'
import { formatAiredTime, formatDate, formatDuration } from '@/lib/format'
import type { TReplay } from '@/types/strapi'
import { m } from '#/paraglide/messages'
import { pageMeta } from '@/lib/seo'

export const Route = createFileRoute('/replays/$slug')({
  component: ReplayDetail,
  notFoundComponent: ReplayNotFound,
  loader: async ({ params }): Promise<{ replay: TReplay }> => {
    const res = await strapiApi.replays.getReplayBySlugData({
      data: params.slug,
    })
    if (!res.data?.length) throw notFound()
    return { replay: res.data[0] }
  },
  head: ({ loaderData }) => {
    const replay = loaderData?.replay
    if (!replay) return {}
    // A replay without its own cover borrows its show's.
    const cover = replay.cover ?? replay.show?.cover
    return {
      meta: pageMeta({
        title: replay.title,
        description: replay.description ?? replay.show?.description,
        image: cover?.url,
        imageAlt: cover?.alternativeText,
        type: 'article',
      }),
    }
  },
})

function ReplayNotFound() {
  return (
    <main className="page-wrap py-16">
      <h1 className="display-title mb-4 text-5xl">{m.replay_not_found_title()}</h1>
      <p className="demo-muted mb-6">
        {m.replay_not_found_text()}
      </p>
      <Link to="/replays" className="demo-button demo-button-secondary">
        {m.replay_back()}
      </Link>
    </main>
  )
}

function ReplayDetail() {
  const { replay } = Route.useLoaderData()
  const duration = formatDuration(replay.duration)
  const date = formatDate(replay.airedAt || replay.publishedAt)
  const time = formatAiredTime(replay.airedAt)

  return (
    <main className="page-wrap pb-16 pt-8">
      <Link to="/replays" className="section-link inline-flex items-center gap-2">
        <ArrowLeft className="h-4 w-4" /> Replay
      </Link>

      <article className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
        <div className="slice-host">
          <SlicedImage
            src={replay.cover?.url}
            alt={replay.cover?.alternativeText || replay.title}
            slices={6}
            className="aspect-square w-full"
          />
        </div>

        <div className="min-w-0">
          <h1 className="display-title mb-6 text-[clamp(2.75rem,6vw,6rem)]">
            {replay.title}
          </h1>

          <dl className="mb-8 flex flex-wrap gap-x-8 gap-y-2 text-base text-[var(--fg-soft)]">
            {replay.show?.slug && (
              <div className="flex gap-2">
                <dt>{m.replay_show_label()}</dt>
                <dd className="m-0">
                  <Link
                    to="/emissions/$slug"
                    params={{ slug: replay.show.slug }}
                  >
                    {replay.show.title}
                  </Link>
                </dd>
              </div>
            )}
            {date && (
              <div className="flex gap-2">
                <dt>{m.replay_aired_label()}</dt>
                <dd className="m-0 text-[var(--ink)]">
                  {time ? m.replay_aired_at({ date, time }) : date}
                </dd>
              </div>
            )}
            {duration && (
              <div className="flex gap-2">
                <dt>{m.replay_duration_label()}</dt>
                <dd className="m-0 text-[var(--ink)]">{duration}</dd>
              </div>
            )}
          </dl>

          <div className="mb-10">
            <SoundCloudEmbed replay={replay} />
          </div>

          {replay.description && (
            <p className="mb-8 max-w-[52ch] text-xl leading-snug">
              {replay.description}
            </p>
          )}

          {replay.blocks && replay.blocks.length > 0 && (
            <div className="prose-editorial read-measure">
              <BlockRenderer blocks={replay.blocks} />
            </div>
          )}
        </div>
      </article>
    </main>
  )
}
