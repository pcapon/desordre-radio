import { useEffect, useRef, useState } from 'react'
import { getStrapiMedia } from '@/lib/strapi-utils'
import { glassMouse, glassSupported, playGlass, preloadGlass } from '@/lib/glass-fx'
import styles from './SlicedImage.module.css'

// Vertical offset per strip. Fixed (not random) so SSR and client agree;
// `seed` rotates the pattern so neighbouring images don't look identical.
const OFFSETS = [-11, 7, -4, 12, -8, 3, -13, 9]

interface SlicedImageProps {
  src: string | undefined | null
  alt?: string | null
  slices?: number
  seed?: number
  /**
   * "hover": on desktop, a whole picture whose strips split while an
   * ancestor `.slice-host` is hovered; on touch screens, split strips that
   * realign while the image crosses the middle of the viewport.
   * "intro": strips start out of line and settle once, on mount.
   */
  mode?: 'hover' | 'intro'
  className?: string
}

/**
 * An image cut into vertical strips knocked out of line, the "désordre":
 * on hover (desktop), or until scrolled into view (touch).
 */
export function SlicedImage({
  src,
  alt,
  slices = 5,
  seed = 0,
  mode = 'hover',
  className = '',
}: SlicedImageProps) {
  const ref = useRef<HTMLDivElement>(null)
  const fxRef = useRef<HTMLDivElement>(null)
  const inView = useInViewOnTouch(ref, mode === 'hover' && Boolean(src))
  const url = src ? getStrapiMedia(src) : ''
  useGlassFx(ref, fxRef, mode === 'hover' ? url : '', slices, seed)

  if (!src) return <div className={`${styles.slices} ${styles.empty} ${className}`} />

  return (
    <div
      ref={ref}
      className={`${styles.slices} ${className}`}
      data-mode={mode}
      data-inview={inView}
      role="img"
      aria-label={alt || undefined}
    >
      {Array.from({ length: slices }, (_, i) => (
        <div
          key={i}
          className={styles.slice}
          style={
            {
              '--i': i,
              '--n': slices,
              '--off': `${OFFSETS[(i + seed) % OFFSETS.length]}%`,
            } as React.CSSProperties
          }
        >
          <img src={url} alt="" loading="lazy" />
        </div>
      ))}
      {/* Desktop hover: the shared WebGL canvas is parked here (glass-fx). */}
      <div ref={fxRef} className={styles.fx} />
    </div>
  )
}

/**
 * Touch screens have no hover: report whether the element sits in the middle
 * band of the viewport, so the strips realign as it scrolls past.
 */
function useInViewOnTouch(
  ref: React.RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  const [inView, setInView] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!enabled || !el || !window.matchMedia('(hover: none)').matches) return
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { rootMargin: '-35% 0px -35% 0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, enabled])

  return inView
}

/**
 * Desktop: play the WebGL glass-plasma transition (lib/glass-fx) over the
 * strips while the `.slice-host` (or the image itself) is hovered/focused,
 * mirroring the CSS :hover / :focus-within rule. The CORS copy of the image
 * is preloaded as it nears the viewport so the first hover is ready.
 */
function useGlassFx(
  ref: React.RefObject<HTMLElement | null>,
  fxRef: React.RefObject<HTMLElement | null>,
  url: string,
  slices: number,
  seed: number,
) {
  useEffect(() => {
    const el = ref.current
    const slot = fxRef.current
    if (!url || !el || !slot || !glassSupported()) return
    const host = el.closest<HTMLElement>('.slice-host') ?? el
    const target = {
      slot,
      url,
      offsets: Array.from(
        { length: slices },
        (_, i) => OFFSETS[(i + seed) % OFFSETS.length] / 100,
      ),
    }

    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        void preloadGlass(url)
        io.disconnect()
      },
      { rootMargin: '300px' },
    )
    io.observe(el)

    const active = () => host.matches(':hover') || host.contains(document.activeElement)
    let on = false
    const sync = () => {
      const next = active()
      if (next !== on) playGlass(target, (on = next))
    }
    const onFocusOut = () => requestAnimationFrame(sync) // activeElement settles after focusout
    // Cursor over the image (0..1) for the parallax; sent before sync so
    // the effect starts where the pointer enters.
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      glassMouse((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
    }
    host.addEventListener('pointerenter', onMove)
    host.addEventListener('pointermove', onMove)
    host.addEventListener('pointerenter', sync)
    host.addEventListener('pointerleave', sync)
    host.addEventListener('focusin', sync)
    host.addEventListener('focusout', onFocusOut)
    return () => {
      io.disconnect()
      host.removeEventListener('pointerenter', onMove)
      host.removeEventListener('pointermove', onMove)
      host.removeEventListener('pointerenter', sync)
      host.removeEventListener('pointerleave', sync)
      host.removeEventListener('focusin', sync)
      host.removeEventListener('focusout', onFocusOut)
    }
  }, [ref, fxRef, url, slices, seed])
}
