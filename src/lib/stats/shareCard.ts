import { buildWorkoutSummary, type CompletedSetLike, type SummaryBlock } from './workoutSummary'
import { workoutTotals } from './totals'

type Row = CompletedSetLike & { rpe?: number | null }
type HeartRate = {
  avgHr?: number | null
  maxHr?: number | null
  samples?: { t: number; hr: number }[]
}
type Options = {
  renderMode: 'summary' | 'detailed'
  showReps: boolean
  showWork: boolean
  showSets: boolean
  showDividers: boolean
  showTagPills: boolean
  showNoise: boolean
  colorCodeRests: boolean
  showBadge: boolean
  hr?: HeartRate
  highlights?: Set<number>
}

const isWork = (row: Row) => !row.type || row.type === 'work'
const duration = (s?: number | null) => s && s > 0
  ? Math.floor(s / 60) + 'm ' + Math.round(s % 60) + 's'
  : ''

/** The picker and the canvas must use the same indices, even after merging breaks. */
export function prepareShareCard(item: { title?: string; duration_s?: number | null; tags?: string[]; sets: Row[] }, date: string) {
  const rows: Row[] = []
  const selectable: { index: number; label: string }[] = []
  for (const row of item.sets) {
    if (row.type?.toLowerCase() === 'prep') continue
    const previous = rows.at(-1)
    if (isWork(row)) {
      selectable.push({ index: rows.length, label: row.set_label || row.round_label || 'Set ' + (rows.length + 1) })
      rows.push(row)
    } else if (previous && !isWork(previous)) {
      previous.duration_s = (previous.duration_s ?? 0) + (row.duration_s ?? 0)
    } else {
      rows.push({ ...row })
    }
  }
  let blocks: SummaryBlock[] | undefined
  return {
    title: item.title || 'Workout', date, duration: duration(item.duration_s), tags: item.tags ?? [],
    rows, selectable, totals: workoutTotals(item.sets),
    summary: () => blocks ??= buildWorkoutSummary(item.sets).blocks
  }
}

type Card = ReturnType<typeof prepareShareCard>
const WIDTH = 1200
const LEFT = 54
const RIGHT = WIDTH - LEFT
const INNER = RIGHT - LEFT
const font = (size: number, weight = 500) => weight + ' ' + size + 'px "Space Grotesk", sans-serif'

function palette() {
  const styles = getComputedStyle(document.documentElement)
  const token = (key: string) => styles.getPropertyValue('--color-' + key).trim()
  return {
    paper: token('surface-1'), ink: token('text-primary'), muted: token('text-muted'),
    line: token('border'), accent: token('accent'), rest: token('rest-bg')
  }
}

function heartRate(ctx: CanvasRenderingContext2D, data: HeartRate, colors: ReturnType<typeof palette>) {
  const x = RIGHT - 402, y = 172, w = 402, h = 70
  ctx.font = font(20)
  ctx.fillStyle = colors.muted
  ctx.fillText('HR', x, y - 16)
  ctx.textAlign = 'right'
  ctx.fillText([data.avgHr && 'Avg ' + data.avgHr, data.maxHr && 'Max ' + data.maxHr]
    .filter(Boolean).join('     ') + ' bpm', RIGHT, y - 16, w - 42)
  ctx.textAlign = 'left'
  const samples = data.samples
  if (!samples?.length) return

  let min = Infinity, peak = samples[0], end = 1
  for (const sample of samples) {
    min = Math.min(min, sample.hr)
    if (sample.hr > peak.hr) peak = sample
    end = Math.max(end, sample.t)
  }
  const pad = Math.max(8, (peak.hr - min) * 0.15)
  const px = (t: number) => x + (t / end) * w
  const py = (hr: number) => y + (peak.hr + pad - hr) / (peak.hr - min + 2 * pad) * h
  if (data.avgHr) {
    ctx.strokeStyle = colors.muted
    ctx.setLineDash([5, 6])
    ctx.beginPath()
    ctx.moveTo(x, py(data.avgHr))
    ctx.lineTo(RIGHT, py(data.avgHr))
    ctx.stroke()
    ctx.setLineDash([])
  }
  ctx.beginPath()
  for (const p of samples) ctx.lineTo(px(p.t), py(p.hr))
  ctx.strokeStyle = colors.accent
  ctx.lineWidth = 3
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(px(peak.t), py(peak.hr), 6, 0, Math.PI * 2)
  ctx.fillStyle = colors.ink
  ctx.fill()
}

/** Measure once, then use those positions both for canvas height and for drawing. */
function summaryLayout(ctx: CanvasRenderingContext2D, blocks: SummaryBlock[], top: number) {
  let y = top
  ctx.font = font(23)
  const groups = blocks.map(block => {
    const titleY = y + 22
    y += 42
    let x = LEFT
    const chips = block.items.map(item => {
      const interval = [item.on, item.off].filter(Boolean).join(' / ')
      const label = [item.label, item.work, interval].filter(Boolean).join('   ') || item.baseRaw
      const text = (item.count && item.count > 1 ? item.count + ' × ' : '') + label
      const width = Math.min(INNER, Math.ceil(ctx.measureText(text).width) + 32)
      if (x > LEFT && x + width > RIGHT) {
        x = LEFT
        y += 64
      }
      const chip = { x, y, width, text }
      x += width + 10
      return chip
    })
    y += 84
    return { title: block.title, titleY, chips }
  })
  return { groups, bottom: y }
}

export function paintShareCard(canvas: HTMLCanvasElement, card: Card, options: Options) {
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('Canvas unavailable')
  const colors = palette()
  const summary = options.renderMode === 'summary'
  const tags = card.tags
  const tagsPerLine = 4
  const top = 310 + Math.ceil(tags.length / tagsPerLine) * 58
  const layout = summary ? summaryLayout(ctx, card.summary(), top) : null
  const rowHeight = 68
  const bottom = layout?.bottom ?? (top + 36 + card.rows.length * rowHeight)
  const height = Math.max(530, bottom + (options.showBadge ? 94 : 48))
  // Retain every row, scaling only exceptionally tall exports to fit mobile canvas limits.
  const scale = Math.min(1, 16000 / height, Math.sqrt(15_000_000 / (WIDTH * height)))
  const w = Math.ceil(WIDTH * scale), h = Math.ceil(height * scale)
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.fillStyle = colors.paper
  ctx.fillRect(0, 0, WIDTH + 1, height + 1)
  ctx.fillStyle = colors.accent
  ctx.fillRect(0, 0, WIDTH, 10)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.font = font(48, 700)
  ctx.fillStyle = colors.ink
  ctx.fillText(card.title, LEFT, 83, INNER)
  ctx.font = font(22)
  ctx.fillStyle = colors.muted
  ctx.fillText([card.date, card.duration].filter(Boolean).join('    /    '), LEFT, 125, INNER)

  const stats = []
  if (options.showReps) stats.push(['REPS', String(card.totals.totalReps)])
  if (options.showWork) stats.push(['WORK TIME', duration(card.totals.totalWorkSeconds) || '—'])
  if (options.showSets) stats.push(['SETS', String(card.totals.totalSets)])
  const hr = options.hr
  const showHr = hr && (hr.avgHr || hr.maxHr || hr.samples?.length)
  const statWidth = (showHr ? INNER - 436 : INNER) / Math.max(1, stats.length)
  stats.forEach(([label, value], i) => {
    const x = LEFT + i * statWidth
    ctx.font = font(19, 600)
    ctx.fillStyle = colors.muted
    ctx.fillText(label, x, 190)
    ctx.font = font(39, 700)
    ctx.fillStyle = colors.ink
    ctx.fillText(value, x, 237, statWidth - 14)
  })
  if (showHr) heartRate(ctx, hr, colors)

  ctx.font = font(21)
  let x = LEFT
  tags.forEach((tag, i) => {
    const text = '#' + tag
    const column = i % tagsPerLine
    if (!column) x = LEFT
    const y = 265 + 58 * Math.floor(i / tagsPerLine)
    const remaining = Math.min(tags.length - i, tagsPerLine - column)
    const width = Math.min(ctx.measureText(text).width + 24, (RIGHT - x + 12) / remaining - 12)
    if (options.showTagPills) {
      ctx.fillStyle = colors.line
      ctx.beginPath()
      ctx.roundRect(x, y, width, 38, 9)
      ctx.fill()
    }
    ctx.fillStyle = colors.ink
    ctx.fillText(text, x + (options.showTagPills ? 12 : 0), y + 26, width - 24)
    x += width + 12
  })

  ctx.fillStyle = colors.line
  ctx.fillRect(LEFT, top - 40, INNER, 2)
  ctx.fillStyle = colors.muted
  ctx.font = font(19, 600)
  ctx.fillText(summary ? 'SUMMARY' : 'SESSION', LEFT, top)
  if (layout) {
    for (const group of layout.groups) {
      ctx.font = font(26, 700)
      ctx.fillStyle = colors.ink
      ctx.fillText(group.title, LEFT, group.titleY + 10, INNER)
      ctx.font = font(23)
      for (const chip of group.chips) {
        ctx.fillStyle = colors.line
        ctx.fillRect(chip.x, chip.y, chip.width, 54)
        ctx.fillStyle = colors.ink
        ctx.fillText(chip.text, chip.x + 16, chip.y + 35, chip.width - 32)
      }
    }
  } else {
    ctx.textAlign = 'right'
    for (const [label, offset] of [['TIME', 316], ['REPS', 212], ['WEIGHT', 86], ['RPE', 0]] as const) {
      ctx.fillText(label, RIGHT - offset, top)
    }
    ctx.textAlign = 'left'
    let previousRound = ''
    card.rows.forEach((row, i) => {
      const y = top + 24 + i * rowHeight
      const work = isWork(row)
      const round = work ? row.round_label ?? '' : ''
      const highlighted = options.highlights?.has(i)
      ctx.fillStyle = highlighted ? colors.accent : !work && options.colorCodeRests ? colors.rest : colors.line
      ctx.globalAlpha = highlighted ? 0.18 : !work && options.colorCodeRests ? 0.7 : i % 2 ? 0.28 : 0
      ctx.fillRect(LEFT - 14, y, INNER + 28, rowHeight)
      ctx.globalAlpha = 1
      if (options.showDividers && previousRound && round && round !== previousRound) {
        ctx.fillStyle = colors.muted
        ctx.fillRect(LEFT - 14, y, INNER + 28, 2)
      }
      if (round) previousRound = round
      if (highlighted) {
        ctx.fillStyle = colors.accent
        ctx.fillRect(LEFT - 14, y, 5, rowHeight)
      }
      ctx.fillStyle = colors.muted
      ctx.font = font(22)
      ctx.fillText(round, LEFT, y + 42, 190)
      ctx.fillStyle = work ? colors.ink : colors.muted
      ctx.font = font(24, 600)
      ctx.fillText(work ? row.set_label || round || 'Set ' + (i + 1) : 'Rest', LEFT + 206, y + 42, 410)
      ctx.textAlign = 'right'
      ctx.font = font(24)
      ctx.fillText(duration(row.duration_s), RIGHT - 316, y + 42, 132)
      if (work) {
        ctx.fillText(String(row.reps ?? ''), RIGHT - 212, y + 42, 90)
        ctx.fillText(String(row.weight ?? ''), RIGHT - 86, y + 42, 106)
        ctx.fillText(String(row.rpe ?? ''), RIGHT, y + 42, 68)
      }
      ctx.textAlign = 'left'
    })
  }
  if (options.showNoise) {
    ctx.fillStyle = colors.ink
    ctx.globalAlpha = 0.055
    for (let n = 0; n < WIDTH * height * 0.00004; n++) {
      ctx.fillRect(Math.random() * WIDTH, Math.random() * height, 1, 1)
    }
    ctx.globalAlpha = 1
  }
  if (options.showBadge) {
    ctx.font = font(20, 600)
    ctx.textAlign = 'right'
    ctx.fillStyle = colors.muted
    ctx.fillText('Logged with KB Suite', RIGHT, height - 38)
  }
}

export async function downloadCard(canvas: HTMLCanvasElement, title: string) {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not encode the card as PNG')
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const link = document.createElement('a')
  link.download = (slug || 'workout') + '-share.png'
  link.href = URL.createObjectURL(blob)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
}
