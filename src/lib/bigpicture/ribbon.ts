import type { PictureProgress } from './preferences'
import { clock } from '$lib/wod/model'

export type RibbonPhase = {
  type: string
  durationSeconds: number
  roundIndex: number
  label: string
  metadata?: {
    role?: string
    movementId?: string
    setLabel?: string
    roundLabel?: string
    exercise?: string
    side?: string
    drills?: unknown[]
  }
}
type Span = { start: number, width: number }
type Block = Span & {
  index: number, role: string, title: string, dose: string
  work: (Span & { label: string, index: number })[]
}

const blockNames: Record<string, string> = {
  prep: 'Warm-up', mobility: 'Mobility', sport: 'GS', strength: 'Strength',
  conditioning: 'Conditioning', support: 'Assistance'
}

function blockName(phases: RibbonPhase[], role: string, compact: boolean) {
  const first = phases[0].metadata
  if (first?.drills || role === 'prep' || role === 'mobility') return blockNames[role] ?? phases[0].label
  const name = first?.exercise || first?.setLabel || phases[0].label
  if (phases.every(p => (p.metadata?.exercise || p.metadata?.setLabel || p.label) === name)) {
    if (compact && name.length > 12) {
      const initials = name.match(/(?:^|[\s-])\p{L}/gu)?.map(s => s.trim().replace('-', '')).join('')
      if (initials && initials.length > 2) return initials.toUpperCase()
    }
    return name
  }
  return blockNames[role] || first?.roundLabel || name
}

// Build the geometry only when the actual execution timeline or the scale changes.
// Continuous flows are a single window. Guided flows keep each work/rest pair.
export function buildRibbon(phases: RibbonPhase[], scale: Exclude<PictureProgress, 'simple'>) {
  const blocks: Block[] = []
  const spans: Span[] = []
  let total = 0
  for (let i = 0; i < phases.length;) {
    const first = phases[i]
    const start = total
    if (first.type === 'prep' || first.type === 'roundTransition') {
      const width = scale === 'time' ? first.durationSeconds : 0.26
      spans.push({ start, width })
      total += width
      i++
      continue
    }
    let end = i + 1
    while (end < phases.length && phases[end].type !== 'roundTransition' &&
      phases[end].roundIndex === first.roundIndex) end++
    const group = phases.slice(i, end)
    const work = group.filter(p => p.type === 'work')
    const role = work[0]?.metadata?.role ?? ''
    const pieces: Block['work'] = []
    const widthPerSet = work.length === 1 ? 2 : 1
    let iteration = 0
    for (const phase of group) {
      const isWork = phase.type === 'work'
      const width = scale === 'time' ? phase.durationSeconds : isWork ? widthPerSet : 0.18
      spans.push({ start: total, width })
      if (isWork) {
        const side = phase.metadata?.side
        iteration++
        const label = side === 'right' ? 'R' : side === 'left' ? 'L' : work.length > 1 ? String(iteration) : ''
        pieces.push({ start: total - start, width, label, index: spans.length - 1 })
      }
      total += width
    }
    if (work.length && total > start) {
      const same = work.every(p => p.durationSeconds === work[0].durationSeconds)
      const dose = work.length === 1 ? clock(work[0].durationSeconds)
        : same ? work.length + ' × ' + clock(work[0].durationSeconds) : work.length + ' sets'
      blocks.push({ start, width: total - start, index: first.roundIndex, role,
        title: blockName(work, role, scale === 'time'), dose, work: pieces })
    }
    i = end
  }
  return { spans, blocks, total }
}

export function markerPosition(ribbon: ReturnType<typeof buildRibbon>, index: number, fraction: number, complete: boolean) {
  if (complete) return 100
  const span = ribbon.spans[index]
  return !span || !ribbon.total ? 0
    : 100 * (span.start + Math.max(0, Math.min(1, fraction)) * span.width) / ribbon.total
}
