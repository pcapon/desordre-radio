import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import {
  Loader2,
  Pause,
  Play,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { usePlayer } from '@/lib/player/player-context'
import { LIVE_TRACK, STATION_NAME, formatTime } from '@/lib/player/radio-config'
import { useNowPlaying } from '@/lib/player/use-now-playing'
import { useOnAirShow } from '@/lib/player/use-on-air-show'
import { StrapiImage } from '@/components/strapi-image'
import styles from './RadioPlayer.module.css'
import { m } from '#/paraglide/messages'

export function RadioPlayer() {
  const player = usePlayer()
  const { track, status, isPlaying, isLive, currentTime, duration } = player

  const hasTrack = track !== null
  const isLoading = status === 'loading'

  // AzuraCast's now-playing is shown for the live stream and while idle, so
  // visitors see what's on air before pressing play. Replays show their own info.
  const nowPlaying = useNowPlaying()
  // A playlist linked to a Strapi show brings that show's title and cover.
  const onAirShow = useOnAirShow(nowPlaying?.playlist)
  const showOnAir = isLive || !hasTrack
  // The airing on air brings its own image, else the show cover.
  const onAirImage = onAirShow?.airings?.find((a) => {
    const now = Date.now()
    return Date.parse(a.start) <= now && now < Date.parse(a.end)
  })?.local?.image?.url
  const artworkUrl =
    (showOnAir &&
      ((nowPlaying?.isLive && nowPlaying.artworkUrl) ||
        onAirImage ||
        onAirShow?.cover?.url ||
        nowPlaying?.artworkUrl)) ||
    track?.artworkUrl
  // LIVE_TRACK is a module constant; its title is translated here.
  const trackTitle = track?.kind === 'live' ? m.player_live_title() : track?.title
  const liveTitle =
    showOnAir && nowPlaying?.title ? nowPlaying.title : trackTitle
  const onAirLabel =
    nowPlaying?.show ?? onAirShow?.title ?? nowPlaying?.playlist
  // Airing files are tagged artist = show title: don't repeat it as the label.
  const sameName = (x?: string, y?: string) =>
    Boolean(x && y && x.trim().toLowerCase() === y.trim().toLowerCase())
  const liveSubtitle =
    showOnAir && (nowPlaying?.artist || onAirLabel)
      ? [
          nowPlaying?.artist,
          sameName(nowPlaying?.artist, onAirLabel) ? undefined : onAirLabel,
        ]
          .filter(Boolean)
          .join(' · ')
      : track?.subtitle

  // Primary button: when nothing is loaded yet, default to tuning in live.
  const onPrimary = () => {
    if (!hasTrack) {
      player.play(LIVE_TRACK)
      return
    }
    player.toggle()
  }

  const liveActive = isLive && isPlaying

  // Keyboard shortcuts: Space = play/pause, M = mute. A ref keeps the
  // listener stable while still calling the latest handlers.
  const shortcuts = useRef({ onPrimary, toggleMuted: player.toggleMuted })
  shortcuts.current = { onPrimary, toggleMuted: player.toggleMuted }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      // Leave typing alone, and let a focused button/link handle its own Space.
      if (
        target?.closest('input, textarea, select, [contenteditable="true"]') ||
        (e.code === 'Space' && target?.closest('button, a'))
      ) {
        return
      }
      if (e.code === 'Space') {
        e.preventDefault() // don't scroll the page
        shortcuts.current.onPrimary()
      } else if (e.key === 'm' || e.key === 'M') {
        shortcuts.current.toggleMuted()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const progressFill = `${duration ? (Math.min(currentTime, duration) / duration) * 100 : 0}%`

  return (
    <div className={styles.player} role="region" aria-label={m.player_region()}>
      {/* Transport first, as in a hand-held radio: the big button leads. */}
      <button
        type="button"
        onClick={onPrimary}
        className={styles.play}
        aria-label={isPlaying ? m.player_pause() : m.player_play()}
      >
        {isLoading ? (
          <Loader2 className="h-8 w-8 animate-spin" />
        ) : isPlaying ? (
          <Pause className="h-8 w-8" fill="currentColor" strokeWidth={0} />
        ) : (
          <Play
            className="h-8 w-8 translate-x-[2px]"
            fill="currentColor"
            strokeWidth={0}
          />
        )}
      </button>

      {/* Now playing */}
      <div className={styles.now}>
        <div className={styles.art}>
          {artworkUrl ? (
            <StrapiImage
              src={artworkUrl}
              alt={liveTitle ?? trackTitle}
              className="h-full w-full"
            />
          ) : (
            <span className={styles.artFallback} aria-hidden="true">
              d
            </span>
          )}
        </div>
        <div className="min-w-0">
          {/* Live is already shown by the LIVE badge on the right. */}
          {!isLive && (
            <p className={styles.kicker}>
              {hasTrack
                ? m.player_replay()
                : nowPlaying?.title
                  ? m.player_on_air()
                  : STATION_NAME}
            </p>
          )}
          {track?.href ? (
            <Link to={track.href} className={styles.title}>
              <Marquee>{liveTitle}</Marquee>
            </Link>
          ) : (
            <p className={styles.title}>
              <Marquee>{liveTitle ?? m.player_tap_to_listen()}</Marquee>
            </p>
          )}
          {liveSubtitle && (
            <p className={styles.subtitle}>
              <Marquee>{liveSubtitle}</Marquee>
            </p>
          )}
        </div>
      </div>

      {/* Level meter (live) or seek bar (replay) */}
      {isLive || !hasTrack ? (
        <div className={styles.spectrum} data-on={liveActive} aria-hidden="true">
          {SPECTRUM.map(([h, d], i) => (
            <span
              key={i}
              style={{ '--h': h, '--d': `${d}ms` } as React.CSSProperties}
            />
          ))}
        </div>
      ) : (
        <div className={styles.progress}>
          <span className={styles.time}>{formatTime(currentTime)}</span>
          <input
            type="range"
            className={`${styles.range} ${styles.seek}`}
            min={0}
            max={duration || 0}
            step={1}
            value={Math.min(currentTime, duration || 0)}
            onChange={(e) => player.seek(Number(e.target.value))}
            aria-label={m.player_seek()}
            style={{ '--fill': progressFill } as React.CSSProperties}
          />
          <span className={styles.time}>{formatTime(duration)}</span>
        </div>
      )}

      {/* Live badge + volume */}
      <div className={styles.right}>
        <button
          type="button"
          onClick={() => player.play(LIVE_TRACK)}
          className={styles.liveBtn}
          data-active={liveActive}
          aria-pressed={liveActive}
        >
          <span className={styles.liveRing} aria-hidden="true" />
          <span className="hidden sm:inline">{m.player_live_title()}</span>
        </button>

        <div className={styles.volume}>
          <button
            type="button"
            onClick={player.toggleMuted}
            className={styles.iconBtn}
            aria-label={player.muted ? m.player_unmute() : m.player_mute()}
            title={player.muted ? m.player_unmute_title() : m.player_mute_title()}
          >
            <VolumeIcon muted={player.muted} volume={player.volume} />
          </button>
          <div className={styles.volumePop}>
            <input
              type="range"
              className={`${styles.range} ${styles.volumeRange}`}
              min={0}
              max={1}
              step={0.01}
              value={player.muted ? 0 : player.volume}
              onChange={(e) => player.setVolume(Number(e.target.value))}
              aria-label={m.player_volume()}
              style={
                {
                  '--fill': `${(player.muted ? 0 : player.volume) * 100}%`,
                } as React.CSSProperties
              }
            />
          </div>
        </div>
      </div>

      {/* Small screens hide the seek bar: a hairline along the bottom edge
          still shows how far the replay is. */}
      {hasTrack && !isLive && (
        <span
          className={styles.miniProgress}
          style={{ '--fill': progressFill } as React.CSSProperties}
          aria-hidden="true"
        />
      )}
    </div>
  )
}

// Fixed [peak height, period] per bar so SSR and client markup match.
const SPECTRUM: Array<[number, number]> = [
  [0.9, 620], [0.7, 840], [1, 540], [0.55, 760], [0.8, 900], [0.95, 580],
  [0.6, 700], [0.85, 820], [0.5, 640], [0.75, 980], [0.9, 600], [0.45, 860],
  [0.7, 720], [1, 560], [0.6, 940], [0.8, 680], [0.5, 800], [0.65, 900],
]

function VolumeIcon({ muted, volume }: { muted: boolean; volume: number }) {
  if (muted || volume === 0) return <VolumeX className="h-6 w-6" />
  if (volume < 0.5) return <Volume1 className="h-6 w-6" />
  return <Volume2 className="h-6 w-6" />
}

/* Text that scrolls sideways only when it doesn't fit (mostly on phones);
   otherwise it is a plain ellipsis. The first copy is measured; a second,
   aria-hidden copy follows it so the loop is seamless (-50% = one copy). */
function Marquee({ children }: { children: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null)
  const text = useRef<HTMLSpanElement>(null)
  // Loop duration in seconds, or null when the text fits.
  const [duration, setDuration] = useState<number | null>(null)

  useEffect(() => {
    const boxEl = box.current
    const textEl = text.current
    if (!boxEl || !textEl) return
    const measure = () => {
      const width = textEl.scrollWidth
      // ~40px/s, plus the hold at the start built into the keyframes.
      setDuration(width > boxEl.clientWidth + 1 ? width / 40 + 2 : null)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(boxEl)
    return () => observer.disconnect()
  }, [children])

  return (
    <span
      ref={box}
      className={styles.marquee}
      data-on={duration !== null}
      style={
        duration ? ({ '--dur': `${duration}s` } as React.CSSProperties) : undefined
      }
    >
      <span className={styles.marqueeTrack}>
        <span ref={text} className={styles.marqueeItem}>
          {children}
        </span>
        {duration !== null && (
          <span className={styles.marqueeItem} aria-hidden="true">
            {children}
          </span>
        )}
      </span>
    </span>
  )
}
