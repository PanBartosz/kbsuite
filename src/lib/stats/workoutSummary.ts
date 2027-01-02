import type { Prescription } from '../wod/model'
import { kgLabel } from '../timer/lib/workoutLoads'
import { repTarget } from '../timer/lib/workoutTargets'

export type CompletedSetLike = {
  round_label?: string | null
  set_label?: string | null
  reps?: number | null
  weight?: number | null
  duration_s?: number | null
  type?: string | null
  prescription?: Prescription
}

export type SummaryItem = {
  raw: string
  baseRaw: string
  key: string
  label: string
  work: string
  on?: string
  off?: string
  count?: number
}

export type SummaryBlock = { title: string; items: SummaryItem[] }
export type WorkoutSummary = { text: string; blocks: SummaryBlock[] }

const fmtDur = (seconds?: number | null) => {
  if (!seconds || seconds <= 0) return ''
  const mins = Math.floor(seconds / 60)
  const secs = Math.round(seconds % 60)
  return secs === 0 ? `${mins}:00` : `${mins}:${secs.toString().padStart(2, '0')}`
}

const normalizeRound = (round?: string | null) => {
  if (!round) return ''
  return round.trim().replace(/[-_]?block$/i, '').trim()
}

const normalizeRoundKey = (round?: string | null) =>
  normalizeRound(round || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()

const normalizeLabel = (value: string) => value.replace(/[^a-z0-9]/gi, '').toLowerCase()

const baseLabel = (set: CompletedSetLike, roundName: string) => {
  const label = (set.set_label || set.round_label || 'Work').trim()
  const round = normalizeLabel(roundName)
  const norm = normalizeLabel(label)
  if (round && norm.startsWith(round)) {
    const sliceIdx = Math.min(label.length, roundName.length)
    const trimmed = label.slice(sliceIdx).replace(/^:/, '').trim()
    return trimmed || label
  }
  return label
}

const buildEntry = (
  work: CompletedSetLike,
  rest: CompletedSetLike | null,
  baseLabelValue: string,
  baseLabelNorm: string,
  includeLabel = true
): SummaryItem => {
  const label = includeLabel ? baseLabelValue : ''
  const parts: string[] = []
  const target = work.prescription
  if (target?.target) {
    parts.push(work.reps == null ? 'Reps not logged' : work.reps + (work.reps === 1 ? ' rep' : ' reps'))
  }
  else if (target?.performed) parts.push('done')
  else if (work.reps != null) parts.push(String(work.reps))
  if (work.weight != null) parts.push('@ ' + (target ? kgLabel(work.weight,target.bells) : work.weight))
  if (target?.target) parts.push('· Target ' + repTarget(target.target, target.side))
  const durOn = fmtDur(work.duration_s)
  const durOff = rest?.duration_s ? fmtDur(rest.duration_s) : ''
  const durPart =
    durOn && durOff
      ? ` (${durOn} on / ${durOff} off)`
      : durOn
        ? ` (${durOn})`
        : durOff
          ? ` (${durOff} off)`
          : ''
  const main = includeLabel
    ? parts.length
      ? `${label}: ${parts.join(' ')}`
      : label
    : parts.length
      ? parts.join(' ')
      : label
  const raw = `${main}${durPart}`.trim()
  const workText =
    parts.length > 0
      ? parts.join(' ')
      : !includeLabel && label
        ? label
        : ''
  return {
    raw,
    baseRaw: raw,
    key: [
      baseLabelNorm,
      work.reps ?? '',
      work.weight ?? '',
      ...(target ? [target.target ?? '',target.side ?? '',target.performed ? 'done' : '',target.bells] : []),
      durOn || '',
      durOff || '',
      rest ? 'r' : 'n'
    ]
      .map((p) => String(p).trim())
      .join('|'),
    label: includeLabel ? label : '',
    work: workText,
    on: durOn || '',
    off: durOff || '',
    count: 1
  }
}

// Only equal entries can start the next copy of a pattern. Link occurrences
// backwards once instead of testing every possible length for every entry.
const nextOccurrences = (items: SummaryItem[]) => {
  const next = new Int32Array(items.length)
  const positions = new Map<string, number>()
  for (let i = items.length - 1; i >= 0; i--) {
    const key = items[i].key
    next[i] = positions.get(key) ?? items.length
    positions.set(key, i)
  }
  return next
}

const findCycleAt = (items: SummaryItem[], next: Int32Array, start: number) => {
  const remaining = items.length - start
  let best: { len: number; count: number; coverage: number } | null = null
  for (let j = next[start]; j - start <= remaining / 2; j = next[j]) {
    const len = j - start
    let i = j
    while (i < items.length && items[i].key === items[i - len].key &&
      items[i].count === items[i - len].count) i++
    const count = Math.floor((i - start) / len)
    if (count < 2) continue
    const coverage = len * count
    if (!best || coverage > best.coverage || (coverage === best.coverage && count > best.count)) {
      best = { len, count, coverage }
      if (coverage === remaining) break
    }
  }
  return best
}

export const buildWorkoutSummary = (sets: CompletedSetLike[] = []): WorkoutSummary => {
  if (!Array.isArray(sets) || sets.length === 0) return { text: '', blocks: [] }

  // Group sets by normalized round key (allow non-contiguous merging)
  const blockMap: Record<string, { title: string; sets: CompletedSetLike[] }> = Object.create(null)
  const order: string[] = []
  let currentKey = ''
  let currentTitle = ''
  for (const s of sets) {
    const type = (s.type ?? 'work').toLowerCase()
    if (type === 'roundtransition') continue
    const rawLabel = s.round_label ?? ''
    const displayLabel = normalizeRound(rawLabel) || currentTitle || 'Session'
    const isRest = type !== 'work'
    const key = normalizeRoundKey(isRest && !rawLabel ? currentTitle : rawLabel || currentKey || displayLabel || 'session')
    const titleForBlock = key === currentKey && currentTitle ? currentTitle : displayLabel
    if (!blockMap[key]) {
      blockMap[key] = { title: titleForBlock || 'Session', sets: [] }
      order.push(key)
    }
    blockMap[key].sets.push(s)
    currentKey = key
    currentTitle = blockMap[key].title
  }

  const blocks: SummaryBlock[] = []

  for (const key of order) {
    const seg = blockMap[key]
    const roundName = seg.title || 'Session'
    const list = seg.sets
    const items: SummaryItem[] = []
    let lastNorm = ''
    let i = 0
    while (i < list.length) {
      const curr = list[i]
      const type = (curr.type ?? 'work').toLowerCase()

      if (type === 'work') {
        const next = list[i + 1]
        const hasRest = next && (next.type ?? 'work').toLowerCase() !== 'work'
        const following = list[i + 2]
        const hasTrailingWork =
          hasRest &&
          following &&
          (following.type ?? 'work').toLowerCase() === 'work' &&
          normalizeLabel(baseLabel(following, roundName)) === normalizeLabel(baseLabel(curr, roundName)) &&
          following.duration_s === curr.duration_s &&
          following.reps === curr.reps &&
          following.weight === curr.weight &&
          following.prescription?.target === curr.prescription?.target &&
          following.prescription?.side === curr.prescription?.side &&
          following.prescription?.performed === curr.prescription?.performed &&
          following.prescription?.bells === curr.prescription?.bells

        const label = baseLabel(curr, roundName)
        const norm = normalizeLabel(label)
        const includeLabel = norm !== lastNorm
        lastNorm = norm

        if (hasTrailingWork && !list[i + 3]) {
          const entry = buildEntry(curr, next, label, norm, includeLabel)
          entry.count = 2
          items.push(entry)
          i += 3
          continue
        }

        if (hasRest) {
          items.push(buildEntry(curr, next, label, norm, includeLabel))
          i += 2
        } else {
          items.push(buildEntry(curr, null, label, norm, includeLabel))
          i += 1
        }
      } else {
        // rest-only (dangling) -> omit
        i += 1
      }
    }

    // Collapse identical consecutive items
    const collapsed: SummaryItem[] = []
    let j = 0
    while (j < items.length) {
      let count = 1
      let total = items[j].count ?? 1
      while (j + count < items.length && items[j + count].key === items[j].key) {
        total += items[j + count].count ?? 1
        count++
      }
      const base = { ...items[j], count: total }
      collapsed.push(base)
      j += count
    }

    // Second pass: detect repeating cycles within the sequence (supports multiple cycles per round)
    const pendingPlain: SummaryItem[] = []
    const flushPlain = () => {
      if (pendingPlain.length) {
        blocks.push({ title: roundName, items: [...pendingPlain] })
        pendingPlain.length = 0
      }
    }

    const next = nextOccurrences(collapsed)
    let cursor = 0
    while (cursor < collapsed.length) {
      const cycle = findCycleAt(collapsed, next, cursor)
      if (cycle) {
        flushPlain()
        const pattern = collapsed.slice(cursor, cursor + cycle.len)
        blocks.push({ title: `${cycle.count} × ${roundName}`, items: pattern })
        cursor += cycle.len * cycle.count
        continue
      }
      pendingPlain.push(collapsed[cursor])
      cursor++
    }
    flushPlain()
  }

  const text = blocks
    .map((block) => {
      const joined = block.items
        .map((it) => {
          const prefix = it.count && it.count > 1 ? `${it.count} × ` : ''
          return `${prefix}${it.baseRaw}`
        })
        .join('; ')
      return `- ${block.title}: ${joined}`
    })
    .join('\n')

  return { text, blocks }
}

export const summarizeCompletedWorkout = (sets: CompletedSetLike[] = []) => buildWorkoutSummary(sets).text
