import { createFileRoute, Link } from '@tanstack/react-router'
import { strapiApi } from '@/data/loaders'
import { ReplayList } from '@/components/ReplayList'
import { ArticleCard } from '@/components/ArticleCard'
import { LiveHero } from '@/components/LiveHero'
import { ShowCard } from '@/components/ShowCard'
import { m } from '#/paraglide/messages'

export const Route = createFileRoute('/')({
  component: Home,
  loader: async () => {
    const [eps, arts, shws] = await Promise.allSettled([
      strapiApi.replays.getLatestReplaysData({ data: 8 }),
      strapiApi.articles.getArticlesData({ data: { page: 1 } }),
      strapiApi.shows.getShowsData(),
    ])

    // The home page must render (live hero + player) even when the CMS is
    // down, so a failed section is logged and simply left out.
    const dataOr = <T,>(
      result: PromiseSettledResult<{ data?: Array<T> }>,
      label: string,
    ): Array<T> => {
      if (result.status === 'fulfilled') return result.value.data ?? []
      console.error(`Strapi ${label} fetch failed:`, result.reason)
      return []
    }
    const replays = dataOr(eps, 'replays')
    const articles = dataOr(arts, 'articles')
    // Up to three shows, most recently aired first (already sorted; shows
    // without a published replay come last, by title).
    const shows = dataOr(shws, 'shows').slice(0, 3)

    return { replays, articles, shows }
  },
})

function Home() {
  const { replays, articles, shows } = Route.useLoaderData()

  return (
    <main className="pb-12">
      <LiveHero />

      {replays.length > 0 && (
      <section className="page-wrap mt-24 sm:mt-32">
        <div className="section-head">
          <h2 className="section-title">
            Replay
          </h2>
          <Link to="/replays" className="section-link">
            {m.home_all_replays()}
          </Link>
        </div>
        <ReplayList replays={replays} />
      </section>
      )}

      {shows.length > 0 && (
      <section className="page-wrap mt-24 sm:mt-32">
        <div className="section-head mb-8">
          <h2 className="section-title">
            {m.nav_shows()}
          </h2>
          <Link to="/emissions" className="section-link">
            {m.shows_all()}
          </Link>
        </div>
        <div className="grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
          {shows.map((show, i) => (
            <ShowCard key={show.documentId} show={show} seed={i * 3} />
          ))}
        </div>
      </section>
      )}

      {articles.length > 0 && (
      <section className="page-wrap mt-24 sm:mt-32">
        <div className="section-head mb-8">
          <h2 className="section-title">
            Blog
          </h2>
          <Link to="/blog" className="section-link">
            {m.home_all_articles()}
          </Link>
        </div>
        <div className="grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
          {articles.slice(0, 3).map((article, i) => (
            <ArticleCard
              key={article.documentId}
              article={article}
              seed={i * 3 + 1}
            />
          ))}
        </div>
      </section>
      )}
    </main>
  )
}
