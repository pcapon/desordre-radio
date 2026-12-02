import { getLocale } from '#/paraglide/runtime'
import { m } from '#/paraglide/messages'
import type { TSlot } from '@/types/strapi'
import { intlLocale } from './locale'

/** Localised name of an ISO weekday (1 = Monday); 2024-01-01 was a Monday. */
function weekdayName(isoDay: number): string {
  return new Date(Date.UTC(2024, 0, isoDay)).toLocaleDateString(
    intlLocale(),
    { weekday: 'long', timeZone: 'UTC' },
  )
}

/** Weeks of the month in display order; -1 = last. */
const WEEK_ORDER = [1, 2, 3, 4, -1]
const WEEK_LABELS: Record<number, () => string> = {
  1: m.slot_week_1,
  2: m.slot_week_2,
  3: m.slot_week_3,
  4: m.slot_week_4,
  [-1]: m.slot_week_last,
}

const list = (items: Array<string>) =>
  new Intl.ListFormat(intlLocale(), { type: 'conjunction' }).format(items)

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "20h" / "20h30" in French, "20:00" in English, from "20:00". */
export function formatSlotTime(time: string): string {
  const [h, min] = time.split(':')
  if (getLocale() === 'fr') return `${Number(h)}h${min === '00' ? '' : min}`
  return `${h}:${min}`
}

/**
 * One line per pattern the show's dates were filled with, e.g. "Jeudi ·
 * 20h–22h", "1er et 3e mardi du mois · 18h–20h", "Last Saturday of the month,
 * every 2 months · 23:00–02:00". Patterns whose range has ended are left out.
 */
export function describeSlots(
  slots: Array<TSlot> | undefined,
  today = new Date().toISOString().slice(0, 10),
): Array<string> {
  return (slots ?? [])
    .filter((s) => !s.endDate || s.endDate >= today)
    .map((s) => {
      const isoDays = [...(s.days ?? [])].sort()
      if (isoDays.length === 0) return ''
      const days = list(isoDays.map(weekdayName))
      let rule: string
      if (s.repeat === 'weekly') {
        rule = isoDays.length === 7 ? m.slot_rule_daily() : days
      } else {
        const weeks = WEEK_ORDER.filter((w) => s.weeks?.includes(w)).map(
          (w) => WEEK_LABELS[w](),
        )
        rule = m.slot_rule_monthly({ weeks: list(weeks), days })
        if ((s.everyMonths ?? 1) > 1) {
          rule = m.slot_rule_every_months({ rule, n: String(s.everyMonths) })
        }
      }
      const time = `${formatSlotTime(s.startTime)}–${formatSlotTime(s.endTime)}`
      return `${capitalize(rule)} · ${time}`
    })
    .filter(Boolean)
}
