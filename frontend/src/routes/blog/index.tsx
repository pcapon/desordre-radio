import { createFileRoute } from '@tanstack/react-router'
import { strapiApi } from '@/data/loaders'
import { ArticleCard } from '@/components/ArticleCard'
import { Search } from '@/components/search'
import { Pagination } from '@/components/pagination'
import type { TArticle } from '@/types/strapi'
import { m } from '#/paraglide/messages'
import { pageMeta } from '@/lib/seo'

// Only emit params that are actually present so a bare /blog URL is not
// rewritten to /blog?page=1 (which would 307-redirect). Absent page = 1.
type BlogSearch = { query?: string; page?: number }

function validateSearch(input: Record<string, unknown>): BlogSearch {
  const out: BlogSearch = {}
  if (typeof input.query === 'string' && input.query) out.query = input.query
  const page = Number(input.page)
  if (Number.isFinite(page) && page > 1) out.page = page
  return out
}

type LoaderResult = {
  articles: Array<TArticle>
  pageCount: number
  query?: string
}

export const Route = createFileRoute('/blog/')({
  head: () => ({
    meta: pageMeta({ title: m.nav_blog(), description: m.blog_intro() }),
  }),
  component: BlogPage,
  validateSearch,
  loaderDeps: ({ search }) => ({ search }),
  loader: async ({ deps }): Promise<LoaderResult> => {
    const { query, page } = deps.search
    const res = await strapiApi.articles.getArticlesData({
      data: { query, page },
    })
    return {
      articles: res.data ?? [],
      pageCount: res.meta?.pagination?.pageCount ?? 1,
      query,
    }
  },
})

function BlogPage() {
  const { articles, pageCount, query } = Route.useLoaderData()

  return (
    <main className="page-wrap pb-16 pt-10 sm:pt-16">
      <header className="mb-10 grid gap-6 lg:grid-cols-[1fr_minmax(0,28rem)] lg:items-end">
        <h1 className="section-title text-[clamp(4rem,14vw,12rem)]">Blog</h1>
        <p className="m-0 text-lg leading-snug text-[var(--fg-soft)]">
          {m.blog_intro()}
        </p>
      </header>

      <div className="mb-10 max-w-xl">
        <Search placeholder={m.blog_search()} />
      </div>

      {articles.length === 0 ? (
        <div className="border-t border-dashed border-[var(--line)] py-10">
          <h2 className="display-title mb-3 text-3xl">{m.no_results()}</h2>
          <p className="demo-muted">
            {query
              ? m.blog_no_match({ query })
              : m.blog_empty()}
          </p>
        </div>
      ) : (
        <>
          <div className="grid gap-x-6 gap-y-12 border-t border-dashed border-[var(--line)] pt-10 sm:grid-cols-2 lg:grid-cols-3">
            {articles.map((article, i) => (
              <ArticleCard
                key={article.documentId}
                article={article}
                seed={i * 3}
              />
            ))}
          </div>
          {pageCount > 1 && (
            <div className="mt-10">
              <Pagination pageCount={pageCount} />
            </div>
          )}
        </>
      )}
    </main>
  )
}
