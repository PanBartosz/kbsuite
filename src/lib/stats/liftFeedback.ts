import type { Prescription } from '../wod/model'

export type LiftQuality = Prescription['quality']
export type LiftEntry = {
  prescription?: Prescription | null
  setLabel?: string | null
  set_label?: string | null
}

const isLift = (p?: Prescription | null): p is Prescription =>
  !!p && (p.role === 'sport' || p.role === 'strength') && !!p.target && !p.partOf

export const qualityLabels = {
  controlled: 'Controlled, rests as planned',
  breaks: 'Needed extra rest',
  form: 'Technique faded'
}

export function liftReviews(entries: LiftEntry[]) {
  const lifts = new Map<string,{name:string, quality:LiftQuality}>()
  for (const row of entries) {
    const p = row.prescription
    if (!isLift(p)) continue
    const name = (row.setLabel || row.set_label || p.movement).replace(/ · (?:Right|Left)$/i,'')
    const saved = lifts.get(p.movement)?.quality
    // A summary reports one observation per movement. Be conservative if
    // individual imported sets disagree until the lifter resolves the entry.
    const quality = saved === 'form' || p.quality === 'form' ? 'form' :
      saved === 'breaks' || p.quality === 'breaks' ? 'breaks' : saved ?? p.quality
    lifts.set(p.movement,{name,quality})
  }
  return lifts
}

// Store the review with actual sets only. It must survive edits and reordering
// without entering the template shared with another person.
export function reviewedEntry<T extends LiftEntry>(entry:T,id:string,quality:LiftQuality): T {
  const p = entry.prescription
  if (!isLift(p) || p.movement !== id || p.quality === quality) return entry
  const prescription = {...p}
  if (quality) prescription.quality = quality
  else delete prescription.quality
  return { ...entry, prescription }
}
