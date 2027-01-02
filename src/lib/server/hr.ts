import { sampleHeartRate, type HrSample } from '../hr/samples'
import AdmZip from 'adm-zip'
import FitParser from 'fit-file-parser'
import fs from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'

const dataDir = process.env.KB_SUITE_DATA_DIR
  ? path.resolve(process.env.KB_SUITE_DATA_DIR)
  : path.join(process.cwd(), 'data')
const hrDir = path.join(dataDir, 'hr')
const legacyHrDir = path.join(process.cwd(), 'data', 'hr')
const hrDirs = Array.from(new Set([hrDir, legacyHrDir]))
const HR_SAMPLE_PREVIEW_LIMIT = 200

type HrSummary = {
  avgHr: number | null
  maxHr: number | null
  startTime: number | null
  durationSeconds: number | null
  samples?: HrSample[]
}

const ensureDir = async (dir: string) => {
  await fs.mkdir(dir, { recursive: true }).catch(() => undefined)
}

const safeFilename = (filename: string) => filename.replace(/[^a-zA-Z0-9._-]/g, '_')
const isHrFile = (filename: string) => {
  const lower = filename.toLowerCase()
  return lower.endsWith('.fit') || lower.endsWith('.tcx')
}

const listHrFiles = async (dir: string) => {
  const entries = await fs.readdir(dir)
  return entries.filter(isHrFile)
}

const summaryExists = async (dir: string) => {
  try {
    await fs.access(path.join(dir, 'summary.json'))
    return true
  } catch {
    return false
  }
}

const candidateDirs = (completedWorkoutId: string) =>
  hrDirs.map((baseDir) => path.join(baseDir, completedWorkoutId))

const resolveAttachmentDir = async (completedWorkoutId: string) => {
  for (const dir of candidateDirs(completedWorkoutId)) {
    const files = await listHrFiles(dir).catch(() => [] as string[])
    if (files.length || (await summaryExists(dir))) return { dir, files }
  }
  return { dir: path.join(hrDir, completedWorkoutId), files: [] as string[] }
}

const writeSummary = async (dir: string, summary: HrSummary) => {
  await fs.writeFile(path.join(dir, 'summary.json'), JSON.stringify(summary, null, 2))
}

const withSamplePreview = (summary: HrSummary): HrSummary => {
  if (!summary.samples?.length) {
    const { samples: _samples, ...rest } = summary
    return rest
  }
  return { ...summary, samples: sampleHeartRate(summary.samples, HR_SAMPLE_PREVIEW_LIMIT) }
}

// Lists never parse an original FIT/TCX file or send graph samples. Older
// attachments without a summary are still discoverable and parsed on demand.
export const readHrMetadataBatch = async (ids: string[]) => {
  const results: Record<string, { attached: boolean; summary: Omit<HrSummary, 'samples'> | null }> = {}
  let next = 0
  await Promise.all(Array.from({ length: Math.min(4, ids.length) }, async () => {
    while (next < ids.length) {
      const id = ids[next++]
      if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id)) continue
      const { dir, files } = await resolveAttachmentDir(id)
      let summary = null
      try {
        const cached = JSON.parse(await fs.readFile(path.join(dir, 'summary.json'), 'utf-8'))
        summary = { avgHr: cached.avgHr ?? null, maxHr: cached.maxHr ?? null,
          startTime: cached.startTime ?? null, durationSeconds: cached.durationSeconds ?? null }
      } catch { /* A visible card can recover an absent or invalid summary. */ }
      results[id] = { attached: files.length > 0, summary }
    }
  }))
  return results
}

// A manual import must never adopt the files of a deleted session.
export const hasHrDirectory=(id:string)=>candidateDirs(id).some(dir=>existsSync(dir))

export async function readOriginalHr(id:string,name:string|null=null) {
  const {dir,files}=await resolveAttachmentDir(id)
  const filename=name??files[0]
  if(!filename||!files.includes(filename))return null
  return {filename,bytes:await fs.readFile(path.join(dir,filename))}
}

export const readHrAttachment = async (
  completedWorkoutId: string,
  options: { details?: boolean; full?: boolean; cachedOnly?: boolean } = {}
) => {
  const wantDetails = options.details === true
  const wantFullSamples = options.full === true
  const maxSamples = wantDetails ? (wantFullSamples ? 0 : HR_SAMPLE_PREVIEW_LIMIT) : 0

  try {
    const { dir, files } = await resolveAttachmentDir(completedWorkoutId)
    const summaryPath = path.join(dir, 'summary.json')
    let summary: HrSummary | null = null
    let parsedFromFile = false

    try {
      summary = JSON.parse(await fs.readFile(summaryPath, 'utf-8'))
    } catch {
      if (files[0] && !options.cachedOnly) {
        const buffer = await fs.readFile(path.join(dir, files[0]))
        summary = await parseHrFile(buffer, files[0], wantDetails, maxSamples)
        parsedFromFile = true
        if (summary) {
          const persistable = wantFullSamples ? withSamplePreview(summary) : summary
          await writeSummary(dir, persistable)
        }
      }
    }

    if (!options.cachedOnly && wantDetails && wantFullSamples && files[0] && !parsedFromFile) {
      const buffer = await fs.readFile(path.join(dir, files[0]))
      const detailed = await parseHrFile(buffer, files[0], true, 0)
      if (detailed) {
        summary = detailed
        await writeSummary(dir, withSamplePreview(detailed))
      }
    }

    if (!options.cachedOnly && wantDetails && !wantFullSamples && summary && !summary.samples?.length && files[0]) {
      const buffer = await fs.readFile(path.join(dir, files[0]))
      const detailed = await parseHrFile(buffer, files[0], true, HR_SAMPLE_PREVIEW_LIMIT)
      if (detailed) {
        summary = detailed
        await writeSummary(dir, detailed)
      }
    }

    if (!wantDetails && summary) {
      const { samples: _samples, ...metadata } = summary
      return { attached: files.length > 0, files, summary: metadata }
    }
    return { attached: files.length > 0, files, summary }
  } catch {
    return { attached: false, files: [] as string[], summary: null }
  }
}

export const rebuildHrAttachmentSummary = async (completedWorkoutId: string) => {
  const { dir, files } = await resolveAttachmentDir(completedWorkoutId)
  if (!files[0]) {
    return { attached: false, files, filename: null, summary: null, updated: false }
  }

  const buffer = await fs.readFile(path.join(dir, files[0]))
  const summary = await parseHrFile(buffer, files[0], true, HR_SAMPLE_PREVIEW_LIMIT)
  if (!summary) {
    return { attached: true, files, filename: files[0], summary: null, updated: false }
  }

  await writeSummary(dir, summary)
  return { attached: true, files, filename: files[0], summary, updated: true }
}

export const saveHrAttachment = async (completedWorkoutId: string, file: File) => {
  const filename = file.name || 'garmin.fit'
  const lower = filename.toLowerCase()
  const isZip = lower.endsWith('.zip')
  const ext = lower.endsWith('.tcx') ? '.tcx' : '.fit'
  const dir = path.join(hrDir, completedWorkoutId)
  await ensureDir(dir)

  let chosenName = safeFilename(filename).toLowerCase().endsWith(ext)
    ? safeFilename(filename)
    : `${safeFilename(filename)}${ext}`
  let buffer = Buffer.from(await file.arrayBuffer())

  if (isZip) {
    const zip = new AdmZip(buffer)
    const fitEntry = zip
      .getEntries()
      .find(
        (entry: any) =>
          !entry.isDirectory &&
          (entry.entryName.toLowerCase().endsWith('.fit') ||
            entry.entryName.toLowerCase().endsWith('.tcx'))
      )
    if (!fitEntry) throw new Error('No FIT/TCX inside zip')
    if(fitEntry.header.size>32*1024*1024)throw new Error('Uncompressed HR file exceeds 32 MiB')
    chosenName = safeFilename(path.basename(fitEntry.entryName))
    buffer = Buffer.from(fitEntry.getData())
  }

  if (!buffer) throw new Error('Failed to read file')
  await fs.writeFile(path.join(dir, chosenName), buffer)
  const summary = await parseHrFile(buffer, chosenName, true, HR_SAMPLE_PREVIEW_LIMIT)
  if (summary) {
    await writeSummary(dir, summary)
  }
  return { filename: chosenName, summary }
}

export const deleteHrAttachment = async (completedWorkoutId: string) => {
  await Promise.all(
    candidateDirs(completedWorkoutId).map((dir) => fs.rm(dir, { recursive: true, force: true }))
  )
}

// Accumulate statistics without duplicating long recordings or spreading all values
// into Math.max. Only keep per-sample objects when a graph is requested.
const parseHrFile = async (
  buffer: Buffer<ArrayBuffer>,
  filename: string,
  includeSamples = false,
  maxSamples = HR_SAMPLE_PREVIEW_LIMIT
): Promise<HrSummary | null> => {
  let first = Infinity
  let last = -Infinity
  let sum = 0
  let count = 0
  let peak = -Infinity
  const samples: HrSample[] = []

  const add = (t: number, hr?: number) => {
    const validTime = Number.isFinite(t)
    if (validTime) {
      first = Math.min(first, t)
      last = Math.max(last, t)
    }
    if (hr === undefined || !Number.isFinite(hr)) return
    sum += hr
    count++
    peak = Math.max(peak, hr)
    if (includeSamples && validTime) samples.push({ t, hr })
  }

  try {
    if (filename.toLowerCase().endsWith('.tcx')) {
      const xml = buffer.toString('utf8')
      for (const [block] of xml.matchAll(/<Trackpoint\b[\s\S]*?<\/Trackpoint>/g)) {
        const time = block.match(/<Time>([^<]+)<\/Time>/)?.[1]
        const t = time ? Date.parse(time) : NaN
        if (!Number.isFinite(t)) continue
        const bpm = block.match(/<HeartRateBpm>\s*<Value>(\d+)<\/Value>/)?.[1]
        add(t, bpm === undefined ? undefined : Number(bpm))
      }
      if (!Number.isFinite(first)) {
        for (const [, time] of xml.matchAll(/<Time>([^<]+)<\/Time>/g)) add(Date.parse(time))
        if (!Number.isFinite(first)) return null
      }
    } else {
      const parsed = await new FitParser({ force: true }).parseAsync(buffer)
      for (const record of parsed.records ?? []) {
        add(record.timestamp?.getTime() ?? NaN, record.heart_rate)
      }
    }
  } catch {
    return null
  }

  const startTime = Number.isFinite(first) ? first : null
  return {
    avgHr: count ? Math.round(sum / count) : null,
    maxHr: count ? peak : null,
    startTime,
    durationSeconds: startTime === null ? null : Math.round((last - startTime) / 1000),
    samples: includeSamples ? sampleHeartRate(samples, maxSamples, startTime ?? 0) : undefined
  }
}
