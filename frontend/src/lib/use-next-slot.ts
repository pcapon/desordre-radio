import { useEffect, useState } from 'react'
import type { TAiring, TShow } from '@/types/strapi'

export type TNextSlot = TAiring & { isNow: boolean }

/**
 * The show's current or next airing, from the `airings` Strapi computes from
 * its air dates (the same list it pushes to AzuraCast). AzuraCast's
 * public schedule only looks ~2 days ahead, too short for monthly shows.
 *
 * Evaluated after mount: "now" differs between SSR and the browser, so
 * rendering it on the server would cause hydration mismatches. Re-evaluated
 * every minute so "on air" flips without a reload.
 */
export function useNextSlot(show: Pick<TShow, 'airings'>): {
  slot: TNextSlot | undefined
} {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])

  if (now === null) return { slot: undefined }
  const next = show.airings?.find((a) => Date.parse(a.end) > now)
  return {
    slot: next && { ...next, isNow: Date.parse(next.start) <= now },
  }
}
