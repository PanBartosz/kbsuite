import { operations } from './registry'
import type { Fields } from './core'

const string = { type: 'string' },
  integer = { type: 'integer' },
  number = { type: 'number' },
  bool = { type: 'boolean' }
const object = (properties: Fields = {}, required: string[] = []) => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {})
})
const ref = (name: string) => ({ $ref: '#/components/schemas/' + name })
const array = (items: Fields) => ({ type: 'array', items })
const strings = array(string)
const typed = (...values: string[]) => ({ type: 'string', enum: values })
const day = { type: 'string', format: 'date', example: '2027-01-03' }
const time_zone = { type: 'string', example: 'Europe/Warsaw' }
const rack = { singles: array(number), pairs: array(number), equipment: strings }
const booking = {
  day,
  time_zone,
  profile: ref('Athlete'),
  request: ref('WodRequest'),
  include_phases: bool,
  guided: bool,
  omit_plan: string
}
const source = {
  ...booking,
  sheet: object(),
  yaml_source: string,
  planned_id: string,
  workout_id: string,
  completed_id: string,
  source_etag: string,
  basis: ref('Basis'),
  keep_clock: bool
}
const station = { block: integer, station: integer, expected_movement: string }
const invite = {
  recipient: string,
  message: string,
  planned_for: integer,
  include_notes: bool,
  include_tags: bool,
  omit_loads: { ...bool, default: true }
}
const yaml = { yaml_source: string }
const settings = object({
  settings: object({
    theme: typed('light', 'dark', 'vibrant', 'sand', 'neon', 'midnight'),
    timer: object({
      bigPictureLayout: typed('classic', 'split', 'band', 'dial', 'focus', 'halves', 'score'),
      bigPictureProgress: typed('simple', 'time', 'sets')
    }),
    editor: object(),
    counter: object(),
    aiInsightsPrompt: string
  })
})
const workoutFields = {
  title: string,
  notes: string,
  tags: strings,
  started_at: integer,
  finished_at: integer,
  duration_s: number,
  rpe: number
}
const profileFields = {
  version: { const: 1 },
  ...rack,
  preferred: strings,
  excluded: strings,
  unavailableFormats: strings,
  aliases: array(object()),
  references: array(object()),
  defaultKg: number,
  defaultPairKg: number,
  variantLoads: bool,
  maxIncreasePercent: number,
  mix: object(),
  exploration: number,
  progression: string,
  since: day,
  minutes: integer,
  goal: string,
  scale: string,
  firstSide: typed('left', 'right'),
  warmupMinutes: integer,
  rangeMinutes: integer,
  weeklyHoldSeconds: integer,
  sessionsPerWeek: integer,
  mobilityArea: string,
  priorityLift: string,
  rangeChecks: array(object()),
  rules: object()
}
const extraSchemas = {
  Athlete: object(profileFields, [
    'version',
    'singles',
    'pairs',
    'equipment',
    'preferred',
    'excluded',
    'unavailableFormats',
    'references',
    'progression',
    'since',
    'minutes',
    'goal',
    'scale',
    'firstSide'
  ]),
  WodRequest: object({
    day,
    minutes: integer,
    goal: string,
    scale: string,
    readiness: string,
    seed: integer,
    focus: string,
    format: string,
    exclude: strings,
    skipPatterns: strings,
    rack: object(rack, Object.keys(rack)),
    exploration: number,
    warmupMinutes: integer,
    rangeMinutes: integer,
    mobilityArea: string
  }),
  Basis: object({
    day,
    time_zone,
    omit_plan: { type: ['string', 'null'] },
    profile_revision: integer,
    rules: string,
    engine: integer,
    history: string,
    planner: string,
    yaml_hash: string,
    sheet_hash: string
  }),
  Edit: object(
    {
      op: typed('swap', 'lock', 'reroll', 'scale', 'set_load', 'match_clock', 'omit_loads'),
      ...station,
      locked: bool,
      movement: string,
      scale: string,
      kg_per_bell: number,
      choices: object()
    },
    ['op']
  ),
  Wod: object({
    title: string,
    request: ref('WodRequest'),
    sheet: object(),
    blocks: array(object()),
    basis: ref('Basis'),
    ...yaml,
    duration_s: number,
    unresolved_loads: array(object()),
    warnings: strings,
    reasoning: strings,
    phases: array(object()),
    timer_ready: bool,
    builder_editable: bool,
    changed_blocks: array(integer)
  }),
  Invite: object({
    ...invite,
    id: string,
    title: string,
    ...yaml,
    notes: string,
    tags: strings,
    etag: string,
    status: string
  }),
  Links: object({ builder: string, timer: string, big_picture: string })
}
const body: Fields = {
  putProfile: ref('Athlete'),
  patchProfile: object(profileFields),
  previewProfile: {
    oneOf: [
      object(yaml, ['yaml_source']),
      object({ profile: ref('Athlete') }, ['profile']),
      object({ patch: object(profileFields) }, ['patch'])
    ]
  },
  previewWod: object({ ...booking, basis: ref('Basis') }, ['day', 'time_zone']),
  previewWorkout: object({ ...yaml, include_phases: bool, guided: bool }, ['yaml_source']),
  transformWod: object({ ...source, operations: array(ref('Edit')) }, ['day', 'time_zone', 'operations']),
  listAlternatives: object({ ...source, ...station }, ['day', 'time_zone', 'block', 'station']),
  patchSettings: settings,
  replaceSettings: settings,
  patchCompletedWorkout: object({
    ...workoutFields,
    set_changes: array(
      object(
        {
          id: string,
          reps: integer,
          weight: number,
          duration_s: number,
          performed: bool,
          quality: typed('controlled', 'breaks', 'form'),
          rpe: number
        },
        ['id']
      )
    )
  }),
  previewInvite: object(invite, ['recipient']),
  sendInvite: object({ ...invite, preview_hash: string }, ['recipient', 'preview_hash']),
  respondToInvite: object({ action: typed('accept', 'reject', 'seen'), planned_for: integer }, ['action']),
  previewProgram: ref('ProgramRunInput'),
  saveAnalysis: object({ analysis: object() })
}
const responses: Fields = {
  getProfile: ref('Athlete'),
  putProfile: ref('Athlete'),
  patchProfile: ref('Athlete'),
  previewProfile: object({
    userId: string,
    username: string,
    revision: integer,
    base_etag: { type: ['string', 'null'] },
    profile: ref('Athlete'),
    changed: strings,
    removed: strings,
    warnings: strings
  }),
  getCatalog: object({
    movements: array(object()),
    formats: array(object()),
    scales: array(object()),
    goals: array(object()),
    progressions: array(object()),
    equipment: strings,
    readiness: array(object()),
    defaults: ref('WodRequest'),
    areas: array(object())
  }),
  getTrainingContext: object({
    basis: ref('Basis'),
    dose: object(),
    stage: object(),
    recent: array(object()),
    calendar: array(object()),
    needs_profile: bool
  }),
  previewWod: ref('Wod'),
  transformWod: ref('Wod'),
  listAlternatives: object({ movement: string, items: array(object()) }),
  previewWorkout: object({
    duration_s: number,
    work_s: number,
    rest_s: number,
    blocks: integer,
    timer_ready: bool,
    builder_editable: bool,
    phases: array(object())
  }),
  patchSettings: settings,
  replaceSettings: settings,
  getSettings: settings,
  getSnapshot: object({ item: object(yaml) }),
  similarWorkouts: object({ source: ref('CompletedWorkout'), suggestions: array(object()) }),
  previewInvite: object({
    invite: ref('Invite'),
    preview_hash: string,
    plan_etag: string,
    warnings: strings
  }),
  sendInvite: object({ invite: ref('Invite') }),
  listInvites: object({ items: array(ref('Invite')), pendingCount: integer }),
  respondToInvite: object({ invite: ref('Invite'), planned: ref('PlannedWorkout'), links: ref('Links') }),
  previewProgram: object({ spec: object(), workouts: array(object()) }),
  compareProgram: object({ source: ref('ProgramRun'), candidates: array(ref('ProgramRun')) }),
  generateProgram: object({ item: ref('ProgramRun'), planned: array(ref('PlannedWorkout')) }),
  listAnalyses: object({ items: array(object()), total: integer }),
  getAnalysis: object({ analysis: { type: ['object', 'null'] }, settings: object(), meta: object() }),
  saveAnalysis: object({ ok: bool, updatedAt: integer })
}
const query: Fields = {
  getTrainingContext: { day, time_zone },
  exportProfile: { estimates: typed('1'), day, time_zone },
  listPlannedWorkouts: { start: integer, end: integer },
  listCompletedWorkouts: {
    limit: integer,
    offset: integer,
    view: typed('summary'),
    order: typed('performed'),
    from: string,
    to: string,
    time_zone,
    cursor: string
  },
  listInvites: { scope: typed('incoming', 'sent'), status: typed('pending', 'accepted', 'rejected') },
  similarWorkouts: { limit: integer, pool: integer },
  uploadHr: { sync_times: typed('0', '1') },
  downloadHr: { name: string }
}
const examples: Fields = {
  patchSettings: { settings: { timer: { bigPictureLayout: 'halves', bigPictureProgress: 'sets' } } },
  previewProfile: { patch: { minutes: 45 } },
  patchProfile: { minutes: 45 },
  previewWod: {
    day: '2027-01-03',
    time_zone: 'Europe/Warsaw',
    request: { goal: 'mixed', focus: 'oalc', minutes: 45, seed: 17 }
  },
  patchCompletedWorkout: { set_changes: [{ id: 'set-42', reps: 5, quality: 'breaks' }] },
  previewInvite: { recipient: 'training-partner', omit_loads: true },
  respondToInvite: { action: 'accept' },
  previewProgram: { spec: { kind: 'dep-total-work', startDate: '2027-01-03' } }
}

export function extendedApi(doc: Fields) {
  const { schemas } = doc.components
  Object.assign(schemas, extraSchemas)
  Object.assign(schemas.Error.properties, {
    code: string,
    request_id: string,
    issues: array(object({ path: string, message: string }))
  })
  Object.assign(schemas.Me.properties, { capabilities: strings, contract: string })
  Object.assign(schemas.Prescription.properties, {
    quality: typed('controlled', 'breaks', 'form'),
    workSeconds: integer,
    restSeconds: integer
  })
  Object.assign(schemas.CompletedSet.properties, { target: { type: ['object', 'null'] }, actual: object() })
  Object.assign(schemas.CompletedWorkout.properties, { has_wod: bool, totals: object() })
  Object.assign(schemas.CompletedWorkoutInput.properties, {
    ...workoutFields,
    workout_id: { type: ['string', 'null'] },
    planned_workout_id: { type: ['string', 'null'] },
    created_at: integer,
    wod_source: string,
    sets: array(ref('CompletedSet'))
  })
  schemas.PlannedWorkoutInput.properties.planned_for = integer
  delete schemas.PlannedWorkoutInput.required
  schemas.PlannedWorkoutInput.anyOf = [{ required: ['planned_for'] }, { required: ['plannedFor'] }]
  for (const name of ['Workout', 'PlannedWorkout', 'CompletedWorkout']) {
    const input = schemas[name + 'Input']
    if (name !== 'CompletedWorkout') input.properties.basis = ref('Basis')
    const partial = object({ ...input.properties })
    delete partial.properties.id
    if (name === 'CompletedWorkout') {
      delete partial.properties.wod_source
      delete partial.properties.created_at
    }
    body['update' + name] = partial
    body['patch' + name] ??= partial
    responses['patch' + name] = object({ item: ref(name), links: ref('Links') })
    if (name !== 'CompletedWorkout')
      doc.components.responses[name + 'Item'].content['application/json'].schema.properties.links =
        ref('Links')
  }
  for (const [path, id] of [
    ['/api/v1', 'discover'],
    ['/api/v1/openapi', 'getOpenApiAlias'],
    ['/api/v1/openapi.json', 'getOpenApi']
  ]) {
    Object.assign(doc.paths[path].get, { operationId: id, security: [], 'x-effect': 'read' })
  }
  for (const { path, id, summary, method, effect, replay } of operations) {
    const verbs = (doc.paths[path] ??= {})
    const operation = (verbs[method.toLowerCase()] ??= { tags: [path.split('/')[3]], responses: {} })
    Object.assign(operation, { operationId: id, summary, security: [{ bearerAuth: [] }], 'x-effect': effect })
    const params = (operation.parameters ??= [])
    if (id === 'listCompletedWorkouts')
      operation.responses[200].content['application/json'].schema.properties.next_cursor = {
        type: ['string', 'null']
      }
    if (path.includes('{id}') && !params.some((p: Fields) => p.name === 'id'))
      params.push({ in: 'path', name: 'id', required: true, schema: string })
    for (const [name, schema] of Object.entries(query[id] ?? {}))
      params.push({ in: 'query', name, schema, required: id === 'getTrainingContext' })
    function header(name: string, required = false, description?: string) {
      params.push({ in: 'header', name, required, schema: string, description })
    }
    header('X-Expected-User-Id', false, 'Stop if the token belongs to a different account')
    if (replay)
      header(
        'Idempotency-Key',
        effect === 'send',
        'Reuse the same key on retry. Required when saving a WOD with basis.'
      )
    if (['PUT', 'PATCH', 'DELETE'].includes(method) || effect === 'send')
      header('If-Match', method === 'PATCH' || effect === 'send', 'Current ETag, including quotes')
    if (id === 'putProfile')
      header('If-None-Match', false, 'Use * for first import. For replacement use If-Match.')
    if (body[id])
      operation.requestBody = {
        required: true,
        content: { 'application/json': { schema: body[id], example: examples[id] } }
      }
    if (id === 'putProfile') operation.requestBody.content['application/yaml'] = { schema: string }
    if (['patchProfile', 'patchSettings'].includes(id))
      operation.requestBody.content['application/merge-patch+json'] = { schema: body[id] }
    const type =
      id === 'exportProfile'
        ? 'application/yaml'
        : id === 'downloadHr'
          ? 'application/octet-stream'
          : 'application/json'
    const schema =
      type === 'application/json'
        ? responses[id]
        : type === 'application/yaml'
          ? string
          : { ...string, format: 'binary' }
    const status = id === 'sendInvite' ? 201 : 200
    if (schema) operation.responses[status] = { description: summary, content: { [type]: { schema } } }
    if (id === 'putProfile') operation.responses[201] = operation.responses[200]
    if (
      [
        'getProfile',
        'getSettings',
        'getWorkout',
        'getPlannedWorkout',
        'getCompletedWorkout',
        'getProgramRun',
        'getHr',
        'getAnalysis'
      ].includes(id)
    ) {
      const ref = operation.responses[200].$ref
      if (ref) operation.responses[200] = { ...doc.components.responses[ref.split('/').pop()] }
      operation.responses[200].headers = {
        ETag: { schema: string, description: 'Version for conditional writes' }
      }
    }
    for (const status of [400, 401, 403, 404, 409, 412, 413, 422, 428, 429])
      operation.responses[status] = { $ref: '#/components/responses/Error' }
  }
  return doc
}
