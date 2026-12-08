import { Loader2, Pause, Play } from 'lucide-react'
import { usePlayer } from '@/lib/player/player-context'
import { replayToTrack } from '@/lib/replay'
import type { TReplay } from '@/types/strapi'
import styles from './PlayReplayButton.module.css'
import { m } from '#/paraglide/messages'

interface PlayReplayButtonProps {
  replay: TReplay
  /** "icon" = round icon button (cards); "full" = labelled pill (detail page). */
  variant?: 'icon' | 'full'
  className?: string
}

/**
 * Plays (or pauses) a given replay through the global player. Reflects the
 * live player state so a card shows "playing" while its replay is on air.
 */
export function PlayReplayButton({
  replay,
  variant = 'icon',
  className = '',
}: PlayReplayButtonProps) {
  const player = usePlayer()
  const track = replayToTrack(replay)

  if (!track) return null

  const isThis = player.track?.id === track.id
  const isPlaying = isThis && player.isPlaying
  const isLoading = isThis && player.status === 'loading'

  const onClick = (e: React.MouseEvent) => {
    // These buttons frequently live inside <Link> cards.
    e.preventDefault()
    e.stopPropagation()
    if (isThis) player.toggle()
    else player.play(track)
  }

  const Icon = isLoading ? Loader2 : isPlaying ? Pause : Play
  const label = isPlaying
    ? m.replay_pause()
    : m.replay_listen_to({ title: replay.title })

  if (variant === 'full') {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`demo-button ${className}`}
        aria-label={label}
      >
        <Icon className={`h-5 w-5 ${isLoading ? 'animate-spin' : ''}`} />
        {isPlaying ? m.replay_playing() : m.replay_listen()}
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`${styles.fab} ${isPlaying ? styles.active : ''} ${className}`}
      aria-label={label}
    >
      <Icon
        className={`h-5 w-5 ${isLoading ? 'animate-spin' : ''} ${
          !isPlaying && !isLoading ? 'translate-x-[1px]' : ''
        }`}
      />
    </button>
  )
}
