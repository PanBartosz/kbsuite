import { kgLabel } from './workoutLoads'
import { repTarget, type WorkInfo } from './workoutTargets'

type Drill = {
  durationSeconds: number
  metadata: WorkInfo & { setLabel: string, exercise?: string, cue?: string, firstSide?: string }
}

const duration = (s: number) => s < 60 ? s + ' s'
  : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
const sideName = (side?: string) => side === 'left' ? 'Left' : 'Right'
const base = (m: Drill['metadata']) => m.setLabel.replace(/\s*·\s*(left|right)$/i, '')

function pair(a: Drill, b?: Drill) {
  const x = a.metadata, y = b?.metadata
  return y && (x.side === 'left' || x.side === 'right') && y.side === (x.side === 'left' ? 'right' : 'left') &&
    x.movementId === y.movementId && base(x) === base(y) && a.durationSeconds === b.durationSeconds &&
    x.bells === y.bells && x.weight === y.weight && x.plannedReps === y.plannedReps
}

// Fold adjacent identical doses only. In particular R,L,R,L is two holds
// per side, but R,L,R and two differently loaded passes stay distinct.
export function drillList(drills: Drill[]) {
  const rows: { name: string, dose: string, cues: string[], count: number }[] = []
  let previous = ''
  for (let i = 0; i < drills.length; i++) {
    const current = drills[i]
    const m = current.metadata
    const other = pair(current, drills[i+1]) ? drills[++i].metadata : undefined
    const key = JSON.stringify([current.durationSeconds, m.movementId, m.setLabel, m.side, m.bells,
      m.plannedReps, m.weight, m.cue, m.firstSide, other?.side, other?.cue])
    if (previous === key) {
      rows[rows.length-1].count++
      continue
    }
    previous = key
    const both = !!other || m.side === 'switch'
    const perSide = both ? ' per side' : ''
    const time = duration(current.durationSeconds / (!other && both ? 2 : 1)) + perSide
    const reps = m.plannedReps ? repTarget(m.plannedReps, m.side) + (other ? perSide : '') : ''
    const dose = [reps || time, m.weight && kgLabel(m.weight,m.bells)].filter(Boolean).join(' · ')
    const cues: string[] = []
    if (other && other.cue !== m.cue) {
      if (m.cue) cues.push(sideName(m.side) + ' · ' + m.cue)
      if (other.cue) cues.push(sideName(other.side) + ' · ' + other.cue)
    } else {
      if (m.cue) cues.push(m.cue)
      const first = other ? m.side : m.firstSide
      if (both && first) cues.push(sideName(first) + ' side first.')
    }
    if (reps) cues.push('Allow ' + time + ' for each set.')
    rows.push({ name: other ? base(m) : m.setLabel, dose, cues, count:1 })
  }
  return rows.map(({count,dose,...rest}) => ({...rest, dose:count > 1 ? count + ' × ' + dose : dose}))
}
