import { parseArgs, isDeepStrictEqual } from 'node:util'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { exportHistory, importHistory } from './kb-history.mjs'

const help = `kb [--instance NAME] me
kb profile export | diff FILE | import FILE | patch FILE.json
kb wod preview FILE.json | transform FILE.json | plan PREVIEW.json [--at ISO]
kb history list | export FILE.json | import FILE.json
Set KB_URL and KB_TOKEN. Use - to read a document from standard input.`

async function read(path) {
  if (!path) throw Error(help)
  if (path !== '-') return readFile(path, 'utf8')
  process.stdin.setEncoding('utf8')
  let input = ''
  for await (const chunk of process.stdin) input += chunk
  return input
}

async function connection(name) {
  const env = process.env
  let url = env.KB_URL,
    token = env.KB_TOKEN,
    userId = env.KB_USER_ID
  if (name) {
    const file = join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'kb-suite', 'instances.json')
    const entry = JSON.parse(await read(file))[name]
    if (!entry?.url || !entry.tokenEnv) throw Error('Expected url and tokenEnv in ' + file)
    url = entry.url
    token = env[entry.tokenEnv]
    userId = entry.userId
  }
  if (!url || !token) throw Error('Missing URL or token. ' + help)
  const base = new URL(url)
  if (
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    (base.protocol !== 'https:' &&
      !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)))
  )
    throw Error('Use HTTPS or a loopback URL')
  const root = base.href.replace(/\/$/, '')
  const request = async (
    path,
    { method = 'GET', body, headers = {}, optional = false, format = 'json' } = {}
  ) => {
    const form = body instanceof FormData
    const response = await fetch(root + '/api/v1/' + path, {
      method,
      headers: {
        authorization: 'Bearer ' + token,
        origin: base.origin,
        ...(userId ? { 'X-Expected-User-Id': userId } : {}),
        ...(body && !form ? { 'content-type': 'application/json' } : {}),
        ...headers
      },
      body: form ? body : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(60000)
    })
    if (response.status === 404 && optional) return null
    if (!response.ok) {
      const error = await response.json().catch(() => ({}))
      throw Error(
        [
          method,
          path,
          response.status,
          error.code,
          error.error,
          error.issues?.[0]?.path,
          error.changed?.join(', ')
        ]
          .filter(Boolean)
          .join(' ')
      )
    }
    if (format === 'bytes') return Buffer.from(await response.arrayBuffer())
    return format === 'yaml' ? response.text() : response.json()
  }
  const me = await request('me')
  if (!me.userId || (userId && me.userId !== userId)) throw Error('Unexpected account')
  userId = me.userId
  return { request, root, me }
}

function localNoon({ day, time_zone }) {
  const utc = Date.parse(day + 'T12:00:00Z')
  const fmt = new Intl.DateTimeFormat('sv-SE', {
    timeZone: time_zone,
    dateStyle: 'short',
    timeStyle: 'medium'
  })
  const displayed = fmt.format(utc).replace(' ', 'T')
  return utc + (utc - Date.parse(displayed + 'Z'))
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { instance: { type: 'string' }, at: { type: 'string' }, help: { type: 'boolean', short: 'h' } }
  })
  const [group, action, file] = positionals
  if (!group || values.help) return help + '\n'
  if (positionals.length > 3 || (values.at && action !== 'plan')) throw Error(help)
  const client = await connection(values.instance)
  const { me, request, root } = client
  if (group === 'me') return me
  if (group === 'profile') {
    if (action === 'export') return request('wod-profile/export', { format: 'yaml' })
    if (!['import', 'diff', 'patch'].includes(action)) throw Error(help)
    const source = await read(file)
    const input = action === 'patch' ? { patch: JSON.parse(source) } : { yaml_source: source }
    const preview = await request('wod-profile/preview', { method: 'POST', body: input })
    if (preview.userId !== me.userId) throw Error('Unexpected account')
    if (action === 'diff') return preview
    const { userId, username, changed, removed, warnings } = preview
    const needsWrite = changed.length + removed.length > 0
    if (needsWrite)
      await request('wod-profile', {
        method: action === 'patch' ? 'PATCH' : 'PUT',
        body: input.patch ?? preview.profile,
        headers: preview.base_etag ? { 'If-Match': preview.base_etag } : { 'If-None-Match': '*' }
      })
    if (!isDeepStrictEqual(await request('wod-profile'), preview.profile))
      throw Error('Profile changed during import')
    return { userId, username, changed, removed, warnings, saved: needsWrite, verified: true }
  }
  if (group === 'wod') {
    const body = JSON.parse(await read(file))
    if (['preview', 'transform'].includes(action)) return request('wod/' + action, { method: 'POST', body })
    if (action === 'plan') {
      const { yaml_source, basis } = body
      if (!yaml_source || !basis?.day || !basis.time_zone) throw Error('Supply the entire preview')
      if (values.at && !/(Z|[+-]\d\d:\d\d)$/i.test(values.at))
        throw Error('Include a UTC offset or Z in --at')
      const when = values.at ? Date.parse(values.at) : localNoon(basis)
      if (!Number.isSafeInteger(when)) throw Error('Invalid date')
      const record = { yaml_source, basis, planned_for: when }
      const key = createHash('sha256').update(JSON.stringify(record)).digest('hex')
      const { item, links } = await request('planned-workouts', {
        method: 'POST',
        body: record,
        headers: { 'Idempotency-Key': key }
      })
      return {
        id: item.id,
        title: item.title,
        planned_for: item.planned_for,
        ...Object.fromEntries(Object.entries(links).map(([k, v]) => [k, root + v]))
      }
    }
  }
  if (group === 'history') {
    if (action === 'list') return request('completed-workouts?view=summary')
    if (!file || file === '-') throw Error('Specify the path of a local archive')
    if (action === 'export') return exportHistory(client, file)
    if (action === 'import') return importHistory(client, JSON.parse(await read(file)))
  }
  throw Error(help)
}

try {
  const output = await main()
  process.stdout.write(typeof output === 'string' ? output : JSON.stringify(output, null, 2) + '\n')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
