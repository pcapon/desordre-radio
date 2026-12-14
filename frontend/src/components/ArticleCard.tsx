import { Link } from '@tanstack/react-router'
import { SlicedImage } from '@/components/SlicedImage'
import { formatDate } from '@/lib/format'
import type { TArticle } from '@/types/strapi'
import cardStyles from './ContentCard.module.css'

export function ArticleCard({
  article,
  seed = 0,
}: {
  article: TArticle
  seed?: number
}) {
  const date = formatDate(article.publishedAt || article.createdAt)
  // Category, author and date on one line under the title.
  const meta = [article.category?.name, article.author?.name, date].filter(
    Boolean,
  )

  return (
    <Link
      to="/blog/$slug"
      params={{ slug: article.slug }}
      className={`${cardStyles.card} slice-host`}
    >
      <div className={cardStyles.media}>
        <SlicedImage
          src={article.cover?.url}
          alt={article.cover?.alternativeText || article.title}
          seed={seed}
          className="h-full w-full"
        />
      </div>
      <h3 className={cardStyles.title}>{article.title}</h3>
      {meta.length > 0 && <p className={cardStyles.meta}>{meta.join(', ')}</p>}
      {article.description && (
        <p className={`${cardStyles.excerpt} line-clamp-3`}>
          {article.description}
        </p>
      )}
    </Link>
  )
}
