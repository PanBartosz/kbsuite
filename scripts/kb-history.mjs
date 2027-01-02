import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'

const format = 'kb-history/1'
const completed = 'completed-workouts'
const collections = { workout_id: 'workouts', planned_workout_id: 'planned-workouts' }
const pick = (item, fields) => Object.fromEntries(fields.map((k) => [k, item[k]]))
const fields = {
  workouts: ['name', 'description', 'yaml_source'],
  'planned-workouts': ['title', 'planned_for', 'yaml_source', 'notes', 'tags'],
  'completed-workouts': [
    'title',
    'workout_id',
    'planned_workout_id',
    'created_at',
    'started_at',
    'finished_at',
    'duration_s',
    'rpe',
    'notes',
    'tags'
  ]
}
function document(kind, item) {
  const data = pick(item, fields[kind])
  if (kind === completed) data.sets = item.sets.map(({ id, actual, target, ...set }) => set)
  return data
}

export async function exportHistory({ request, root, me }, file) {
  const archive = {
    format,
    origin: root,
    userId: me.userId,
    workouts: [],
    'planned-workouts': [],
    items: [],
    missing: []
  }
  const seen = new Set()
  let cursor = ''
  do {
    const page = await request(completed + '?order=performed&limit=100&cursor=' + cursor)
    for (const entry of page.items) {
      const row = { ...document(completed, entry), id: entry.id }
      for (const [field, kind] of Object.entries(collections)) {
        const key = kind + '/' + encodeURIComponent(row[field])
        if (!row[field] || seen.has(key)) continue
        seen.add(key)
        const record = await request(key, { optional: true })
        if (record)
          archive[kind].push({
            id: record.item.id,
            ...document(kind, record.item),
            is_template: record.item.is_template
          })
        else archive.missing.push(key)
      }
      const path = completed + '/' + encodeURIComponent(row.id)
      if (entry.has_wod) row.wod_source = (await request(path + '/wod')).item.yaml_source
      const hr = await request(path + '/hr')
      if (hr.attached) {
        row.hr = []
        for (const filename of hr.files) {
          const bytes = await request(path + '/hr/file?name=' + encodeURIComponent(filename), {
            format: 'bytes'
          })
          row.hr.push({ filename, data: bytes.toString('base64') })
        }
      }
      const { analysis } = await request(path + '/hr-interval-analysis')
      if (analysis) row.analysis = analysis
      archive.items.push(row)
    }
    cursor = page.next_cursor
  } while (cursor)
  await writeFile(file, JSON.stringify(archive), { flag: 'wx', mode: 0o600 })
  return { file, sessions: archive.items.length, missing: archive.missing }
}

export async function importHistory({ request, root, me }, data) {
  if (data?.format !== format || !data.origin || !data.userId || !Array.isArray(data.items))
    throw Error('Invalid archive')
  const same = data.origin === root && data.userId === me.userId
  const report = {
    userId: me.userId,
    created: 0,
    skipped: 0,
    hr: 0,
    analyses: 0,
    links: [],
    conflicts: [],
    missing: [...(data.missing ?? [])]
  }
  const ids = new Map()
  // Stable across restarts, including an interruption after saving a session but before its attachment.
  async function restore(kind, row) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(row.id) || typeof row.id !== 'string')
      throw Error('Invalid record ID')
    const source = kind + '/' + row.id
    const id = same
      ? row.id
      : 'import-' +
        createHash('sha256')
          .update(JSON.stringify([data.origin, data.userId, me.userId, source]))
          .digest('hex')
    const doc = document(kind, row)
    const template = kind === 'workouts' && row.is_template && (await request(source, { optional: true }))
    if (template?.item?.is_template && template.item.yaml_source === doc.yaml_source) {
      ids.set(source, row.id)
      report.skipped++
      return
    }
    if (kind === completed)
      for (const [field, table] of Object.entries(collections)) {
        if (!doc[field]) continue
        const ref = table + '/' + doc[field]
        doc[field] = ids.get(ref) ?? null
        if (!doc[field] && !report.missing.includes(ref)) report.missing.push(ref)
      }
    const path = kind + '/' + id
    const existing = await request(path, { optional: true })
    if (existing) {
      report.skipped++
      if (!isDeepStrictEqual(document(kind, existing.item), doc)) {
        report.conflicts.push(source)
        return
      }
    } else {
      await request(kind, {
        method: 'POST',
        body: { ...doc, id, ...(kind === completed ? { wod_source: row.wod_source } : {}) }
      })
      report.created++
    }
    ids.set(source, id)
    report.links.push({ source, id })
    if (kind !== completed) return
    if (existing && (row.wod_source || existing.item.has_wod)) {
      const snapshot = await request(path + '/wod', { optional: true })
      if (snapshot?.item?.yaml_source !== row.wod_source) report.conflicts.push(source + '/wod')
    }
    const currentFiles = existing && row.hr ? (await request(path + '/hr')).files : []
    for (const attachment of row.hr ?? []) {
      const { filename } = attachment
      if (!/^[a-zA-Z0-9._-]+\.(fit|tcx)$/i.test(filename)) throw Error('Invalid attachment name')
      const bytes = Buffer.from(attachment.data, 'base64')
      if (currentFiles.includes(filename)) {
        if (
          !bytes.equals(
            await request(path + '/hr/file?name=' + encodeURIComponent(filename), { format: 'bytes' })
          )
        )
          report.conflicts.push(source + '/hr/' + filename)
      } else {
        const body = new FormData()
        body.set('file', new Blob([bytes]), filename)
        await request(path + '/hr?sync_times=0', { method: 'POST', body })
        report.hr++
      }
    }
    if (row.analysis) {
      const pathAnalysis = path + '/hr-interval-analysis'
      const saved = existing && (await request(pathAnalysis)).analysis
      if (saved) {
        if (!isDeepStrictEqual(saved, row.analysis)) report.conflicts.push(source + '/hr-interval-analysis')
      } else {
        await request(pathAnalysis, {
          method: 'POST',
          headers: { 'If-None-Match': '*' },
          body: { analysis: row.analysis }
        })
        report.analyses++
      }
    }
  }
  for (const kind of Object.values(collections)) for (const item of data[kind]) await restore(kind, item)
  for (const row of data.items) await restore(completed, row)
  return report
}
