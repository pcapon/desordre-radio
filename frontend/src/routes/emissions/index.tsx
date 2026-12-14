import { createFileRoute } from '@tanstack/react-router'
import { strapiApi } from '@/data/loaders'
import { ShowCard } from '@/components/ShowCard'
import { m } from '#/paraglide/messages'
import { pageMeta } from '@/lib/seo'

export const Route = createFileRoute('/emissions/')({
  head: () => ({
    meta: pageMeta({ title: m.nav_shows(), description: m.shows_intro() }),
  }),
  component: ShowsPage,
  loader: async () => {
    const res = await strapiApi.shows.getShowsData()
    return { shows: res.data ?? [] }
  },
})

function ShowsPage() {
  const { shows } = Route.useLoaderData()

  return (
    <main className="page-wrap pb-16 pt-10 sm:pt-16">
      <header className="page-head">
        <h1 className="section-title">
          {m.nav_shows()}
        </h1>
        <p>
          {m.shows_intro()}
        </p>
      </header>

      {shows.length === 0 ? (
        <div className="py-10">
          <h2 className="display-title mb-3 text-3xl">{m.shows_empty_title()}</h2>
          <p className="demo-muted">{m.shows_empty_text()}</p>
        </div>
      ) : (
        <div className="grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
          {shows.map((show, i) => (
            <ShowCard key={show.documentId} show={show} seed={i * 3} />
          ))}
        </div>
      )}
    </main>
  )
}
