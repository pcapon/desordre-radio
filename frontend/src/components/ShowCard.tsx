import { Link } from '@tanstack/react-router'
import { SlicedImage } from '@/components/SlicedImage'
import { NextSlot } from '@/components/NextSlot'
import { formatDate } from '@/lib/format'
import { describeSlots } from '@/lib/slots'
import type { TShow } from '@/types/strapi'
import cardStyles from './ContentCard.module.css'
import { m } from '#/paraglide/messages'

export function ShowCard({ show, seed = 0 }: { show: TShow; seed?: number }) {
  const lastAired = formatDate(show.lastAiredAt)
  const rendezVous = describeSlots(show.schedule?.rules)

  return (
    <Link
      to="/emissions/$slug"
      params={{ slug: show.slug }}
      className={`${cardStyles.card} slice-host`}
    >
      <div className={cardStyles.media}>
        <SlicedImage
          src={show.cover?.url}
          alt={show.cover?.alternativeText || show.title}
          seed={seed}
          className="h-full w-full"
        />
      </div>
      <h3 className={cardStyles.title}>{show.title}</h3>
      {show.host && (
        <p className={cardStyles.meta}>{m.show_with({ host: show.host })}</p>
      )}
      {rendezVous.length > 0 && (
        <p className={cardStyles.meta}>{rendezVous.join(' / ')}</p>
      )}
      {show.description && (
        <p className={`${cardStyles.excerpt} line-clamp-3`}>
          {show.description}
        </p>
      )}
      {lastAired && (
        <p className="m-0 mt-3 text-sm text-[var(--fg-soft)]">
          {m.show_last_aired({ date: lastAired })}
        </p>
      )}
      <NextSlot show={show} />
    </Link>
  )
}
