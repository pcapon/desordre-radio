import { afterEach, describe, expect, it } from 'vitest'
import { baseLocale, overwriteGetLocale } from '#/paraglide/runtime'
import { describeSlots } from './slots'
import type { TSlot } from '@/types/strapi'

afterEach(() => overwriteGetLocale(() => baseLocale))

const slot = (extra: Partial<TSlot>): TSlot => ({
  repeat: 'weekly',
  days: [],
  startTime: '20:00',
  endTime: '22:30',
  ...extra,
})

describe('describeSlots', () => {
  it('weekly, in French', () => {
    overwriteGetLocale(() => 'fr')
    expect(describeSlots([slot({ days: [4] })])).toEqual(['Jeudi · 20h–22h30'])
  })

  it('daily, in English', () => {
    overwriteGetLocale(() => 'en')
    expect(describeSlots([slot({ days: [1, 2, 3, 4, 5, 6, 7] })])).toEqual(['Daily · 20:00–22:30'])
  })

  it('monthly with weeks and every N months', () => {
    overwriteGetLocale(() => 'fr')
    expect(
      describeSlots([
        slot({ repeat: 'monthly', days: [2], weeks: [3, 1] }),
        slot({ repeat: 'monthly', days: [6], weeks: [-1], everyMonths: 2 }),
      ]),
    ).toEqual([
      '1er et 3e mardi du mois · 20h–22h30',
      'Dernier samedi du mois, tous les 2 mois · 20h–22h30',
    ])
    overwriteGetLocale(() => 'en')
    expect(
      describeSlots([slot({ repeat: 'monthly', days: [2], weeks: [3, 1] })]),
    ).toEqual(['1st and 3rd Tuesday of the month · 20:00–22:30'])
  })

  it('skips ended and empty patterns', () => {
    expect(
      describeSlots([slot({ days: [4], endDate: '2026-11-30' }), slot({})], '2026-12-01'),
    ).toEqual([])
    expect(describeSlots([slot({ days: [4], endDate: '2026-12-01' })], '2026-12-01')).toHaveLength(1)
  })
})
