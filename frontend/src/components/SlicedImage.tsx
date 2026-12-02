import { useEffect, useRef, useState } from 'react'
import { getStrapiMedia } from '@/lib/strapi-utils'
import styles from './SlicedImage.module.css'

// Vertical offset per strip. Fixed (not random) so SSR and client agree;
// `seed` rotates the pattern so neighbouring images don't look identical.
const OFFSETS = [-11, 7, -4, 12, -8, 3, -13, 9]
// Parallax depth per strip (0..1): how far it follows an ancestor's
// --px/--py pointer vars while sliced. Unequal so the strips drift apart.
const DEPTHS = [0.9, 0.35, 0.7, 0.2, 1, 0.5, 0.8, 0.3]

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
  const inView = useInViewOnTouch(ref, mode === 'hover' && Boolean(src))
  useHostParallax(ref, mode === 'hover' && Boolean(src))

  if (!src) return <div className={`${styles.slices} ${styles.empty} ${className}`} />

  const url = getStrapiMedia(src)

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
              '--depth': DEPTHS[(i + seed) % DEPTHS.length],
            } as React.CSSProperties
          }
        >
          <img src={url} alt="" loading="lazy" />
          <img src={url} alt="" loading="lazy" className={styles.ca} />
        </div>
      ))}
    </div>
  )
}

/**
 * Desktop parallax: track the mouse over the closest `.slice-host` and write
 * its position (-1..1 on each axis) as --px/--py on the image root, read by
 * the strips. CSS vars, so no re-render.
 */
function useHostParallax(
  ref: React.RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  useEffect(() => {
    const el = ref.current
    const host = el?.closest<HTMLElement>('.slice-host')
    if (!enabled || !el || !host || !window.matchMedia('(hover: hover)').matches) return
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const r = host.getBoundingClientRect()
      el.style.setProperty('--px', String(((e.clientX - r.left) / r.width) * 2 - 1))
      el.style.setProperty('--py', String(((e.clientY - r.top) / r.height) * 2 - 1))
    }
    host.addEventListener('pointermove', onMove)
    return () => host.removeEventListener('pointermove', onMove)
  }, [ref, enabled])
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
 * Chromatic aberration: red shifted left, blue shifted right, green in place,
 * screened back together. Rendered once in the root document and referenced
 * by the strips' overlay copy as `filter: url(#chromatic-aberration)`.
 */
export function ChromaticAberrationFilter() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
      <filter id="chromatic-aberration" colorInterpolationFilters="sRGB">
        <feColorMatrix in="SourceGraphic" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red" />
        <feOffset in="red" dx="-3" result="red-shifted" />
        <feColorMatrix in="SourceGraphic" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="green" />
        <feColorMatrix in="SourceGraphic" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blue" />
        <feOffset in="blue" dx="3" result="blue-shifted" />
        <feBlend in="red-shifted" in2="green" mode="screen" result="red-green" />
        <feBlend in="red-green" in2="blue-shifted" mode="screen" />
      </filter>
    </svg>
  )
}
