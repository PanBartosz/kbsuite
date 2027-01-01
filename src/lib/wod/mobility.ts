import { clock, dateStamp, type RangeCheck } from './model'
import type { Analysis, Sides } from './history'

export const emphasisNames = { auto:'Follow the session', focus:'Prioritise this range', maintain:'Give other areas priority' }
export function sideTime(pair?: Sides) {
  return pair && pair.left !== pair.right ? 'L '+clock(pair.left)+' · R '+clock(pair.right) : clock(pair?.left ?? 0)
}
export function observation(entry: RangeCheck) {
  const values = [entry.left !== undefined ? 'L '+entry.left+' cm' : '', entry.right !== undefined ? 'R '+entry.right+' cm' : '']
  return [...values,entry.note].filter(Boolean).join(' · ')
}

// Assessment and exercise time are independent observations. A choice can
// change the next practice block. A larger or smaller number by itself cannot.
export function rangeStatus(analysis: Analysis, key: string, days: number) {
  const log = analysis.mobility.get(key)
  const check = analysis.rangeChecks.get(key)
  const age = check ? (dateStamp(analysis.day) - dateStamp(check.day))/86400000 : log?.first
  const remaining = days - (age ?? 0)
  return { log, check, remaining, due:remaining <= 0, emphasis:remaining>0 && check ? check.emphasis : 'auto' }
}
