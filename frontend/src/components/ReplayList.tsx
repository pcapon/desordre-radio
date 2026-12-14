import { useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { SlicedImage } from '@/components/SlicedImage'
import { PlayReplayButton } from '@/components/PlayReplayButton'
import { usePlayer } from '@/lib/player/player-context'
import { formatAiredTime, formatDate, formatDuration } from '@/lib/format'
import type { TReplay } from '@/types/strapi'
import styles from './ReplayList.module.css'

/**
 * Replays as a tracklist: air date + time, show + title, duration, play. On fine
 * pointers the hovered replay's cover floats next to the cursor.
 */
export function ReplayList({
  replays,
  hideShow = false,
}: {
  replays: Array<TReplay>
  /** Leave out the show name (e.g. on that show's own page). */
  hideShow?: boolean
}) {
  const player = usePlayer()
  const previewRef = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState<TReplay | null>(null)
  // A replay without its own cover shows its show's.
  const previewUrl = hovered?.cover?.url ?? hovered?.show?.cover?.url

  const onMove = (e: React.MouseEvent) => {
    const el = previewRef.current
    if (!el) return
    el.style.setProperty('--x', `${e.clientX + 24}px`)
    el.style.setProperty('--y', `${e.clientY - 170}px`)
  }

  return (
    <div onMouseMove={onMove} onMouseLeave={() => setHovered(null)}>
      <ul className={styles.list}>
        {replays.map((replay) => {
          const date = formatDate(replay.airedAt || replay.publishedAt)
          const time = formatAiredTime(replay.airedAt)
          const duration = formatDuration(replay.duration)
          const playing =
            player.track?.id === `replay:${replay.documentId}` &&
            player.isPlaying

          return (
            <li
              key={replay.documentId}
              className={styles.row}
              data-playing={playing}
              onMouseEnter={() => setHovered(replay)}
            >
              <Link
                to="/replays/$slug"
                params={{ slug: replay.slug }}
                className={styles.link}
              >
                <span className={styles.date}>
                  {date}
                  {time && <span className={styles.time}>{time}</span>}
                </span>
                <span className={styles.main}>
                  {!hideShow && replay.show?.title && (
                    <span className={styles.show}>{replay.show.title}</span>
                  )}
                  <span className={styles.title}>{replay.title}</span>
                </span>
                <span className={styles.duration}>{duration}</span>
              </Link>
              <PlayReplayButton replay={replay} />
            </li>
          )
        })}
      </ul>

      <div
        ref={previewRef}
        className={styles.preview}
        data-visible={Boolean(previewUrl)}
        aria-hidden="true"
      >
        {hovered && previewUrl && (
          // Keyed so each newly hovered replay replays the settle animation.
          <SlicedImage
            key={hovered.documentId}
            src={previewUrl}
            mode="intro"
            slices={4}
            className="h-full"
          />
        )}
      </div>
    </div>
  )
}
