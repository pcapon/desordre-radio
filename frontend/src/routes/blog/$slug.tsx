import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { strapiApi } from '@/data/loaders'
import { SlicedImage } from '@/components/SlicedImage'
import { BlockRenderer } from '@/components/blocks'
import { formatDate } from '@/lib/format'
import type { TArticle } from '@/types/strapi'
import { m } from '#/paraglide/messages'
import { pageMeta } from '@/lib/seo'

export const Route = createFileRoute('/blog/$slug')({
  component: ArticleReader,
  notFoundComponent: ArticleNotFound,
  loader: async ({ params }): Promise<{ article: TArticle }> => {
    const res = await strapiApi.articles.getArticleBySlugData({
      data: params.slug,
    })
    if (!res.data?.length) throw notFound()
    return { article: res.data[0] }
  },
  head: ({ loaderData }) => {
    const article = loaderData?.article
    if (!article) return {}
    return {
      meta: [
        ...pageMeta({
          title: article.title,
          description: article.description,
          image: article.cover?.url,
          imageAlt: article.cover?.alternativeText,
          type: 'article',
        }),
        ...(article.publishedAt
          ? [{ property: 'article:published_time', content: article.publishedAt }]
          : []),
      ],
    }
  },
})

function ArticleNotFound() {
  return (
    <main className="page-wrap py-16">
      <h1 className="display-title mb-4 text-5xl">{m.article_not_found_title()}</h1>
      <p className="demo-muted mb-6">{m.article_not_found_text()}</p>
      <Link to="/blog" className="demo-button demo-button-secondary">
        {m.article_back()}
      </Link>
    </main>
  )
}

function ArticleReader() {
  const { article } = Route.useLoaderData()
  const date = formatDate(article.publishedAt || article.createdAt)

  return (
    <main className="page-wrap pb-16 pt-8">
      <Link to="/blog" className="section-link inline-flex items-center gap-2">
        <ArrowLeft className="h-4 w-4" /> Blog
      </Link>

      <article className="mt-8">
        <header className="max-w-5xl">
          <h1 className="display-title mb-8 text-[clamp(2.75rem,6.5vw,6.5rem)]">
            {article.title}
          </h1>
          {article.description && (
            <p className="mb-8 max-w-[52ch] text-xl leading-snug">
              {article.description}
            </p>
          )}
          {(article.author?.name || date || article.category?.name) && (
            <dl className="mb-10 flex flex-wrap gap-x-8 gap-y-2 text-base text-[var(--fg-soft)]">
              {article.author?.name && (
                <div className="flex gap-2">
                  <dt>{m.article_by()}</dt>
                  <dd className="m-0 text-[var(--ink)]">
                    {article.author.name}
                  </dd>
                </div>
              )}
              {date && (
                <div className="flex gap-2">
                  <dt>{m.article_published()}</dt>
                  <dd className="m-0 text-[var(--ink)]">{date}</dd>
                </div>
              )}
              {article.category?.name && (
                <div className="flex gap-2">
                  <dt>{m.article_category()}</dt>
                  <dd className="m-0 text-[var(--ink)]">
                    {article.category.name}
                  </dd>
                </div>
              )}
            </dl>
          )}
        </header>

        {article.cover?.url && (
          <figure className="slice-host mb-12">
            <SlicedImage
              src={article.cover.url}
              alt={article.cover.alternativeText || article.title}
              slices={8}
              className="aspect-square w-full max-w-[45rem]"
            />
          </figure>
        )}

        <div className="prose-editorial read-measure">
          {article.blocks && article.blocks.length > 0 ? (
            <BlockRenderer blocks={article.blocks} />
          ) : (
            <p>{m.article_no_content()}</p>
          )}
        </div>
      </article>
    </main>
  )
}
