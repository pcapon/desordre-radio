import { useRef } from 'react'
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
  const media = useRef<HTMLDivElement>(null)

  // Pointer position over the card, -1..1 on each axis, read by the
  // SlicedImage strips for their parallax. CSS vars: no re-render.
  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse' || !media.current) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * 2 - 1
    const y = ((e.clientY - r.top) / r.height) * 2 - 1
    media.current.style.setProperty('--px', String(x))
    media.current.style.setProperty('--py', String(y))
  }

  return (
    <Link
      to="/emissions/$slug"
      params={{ slug: show.slug }}
      className={`${cardStyles.card} slice-host`}
      onPointerMove={onPointerMove}
    >
      <div ref={media} className={cardStyles.media}>
        <SlicedImage
          src={show.cover?.url}
          alt={show.cover?.alternativeText || show.title}
          seed={seed}
          className="h-full w-full"
        />
      </div>
      {rendezVous.length > 0 && (
        <p className="eyebrow mt-4 mb-0">{rendezVous.join(' / ')}</p>
      )}
      <h3 className={cardStyles.title}>{show.title}</h3>
      {show.description && (
        <p className="line-clamp-3 text-[0.95rem] leading-relaxed text-[var(--fg-soft)]">
          {show.description}
        </p>
      )}
      <div className="mt-auto pt-3 text-sm">
        {show.host && <p className="m-0">{m.show_with({ host: show.host })}</p>}
        {lastAired && (
          <p className="m-0 mt-1 text-[var(--fg-soft)]">
            {m.show_last_aired({ date: lastAired })}
          </p>
        )}
        <NextSlot show={show} />
      </div>
    </Link>
  )
}
