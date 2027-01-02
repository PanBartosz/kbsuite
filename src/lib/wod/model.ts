import * as v from 'valibot'

const number = (min: number, max: number) => v.pipe(v.number(), v.finite(), v.minValue(min), v.maxValue(max))
const integer = (min: number, max: number) => v.pipe(number(min, max), v.integer())
const line = (max: number) => v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(max), v.regex(/^[^\n\r\u0000]+$/))
const key = v.pipe(line(48), v.regex(/^[a-z][a-z0-9-]*$/), v.check((x) => x !== 'constructor' && x !== 'prototype'))
const list = <T extends v.GenericSchema>(item: T, max = 100, min = 0) =>
  v.pipe(v.array(item), v.minLength(min), v.maxLength(max))
const names = (max = 50) => list(line(80), max)
const weight = number(0.1, 500)
const modifier = number(0.05, 2)
const role = v.picklist(['prep', 'sport', 'strength', 'support', 'conditioning', 'mobility'])
const style = v.picklist(['flow', 'pace', 'clock', 'sets', 'amrap', 'task'])
const counter = v.picklist(['lockout', 'swing', 'disabled'])
const side = v.picklist(['both', 'switch', 'alternate'])
const date = v.pipe(v.string(), v.isoDate(), v.check(x => {
  const ms = Date.parse(x)
  return isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === x
}, 'Use an existing date.'))

export const movementSchema = v.strictObject({
  id: key,
  name: line(70),
  aliases: v.optional(names(), []),
  roles: list(role, 6, 1),
  patterns: list(key, 12, 1),
  equipment: v.optional(list(key, 8), []),
  bells: integer(0, 2),
  side,
  counter,
  cue: line(200),
  // reps per strength set, station or minute of a fixed clock. Time-only work has neither field.
  reps: v.optional(integer(1, 200)),
  rpm: v.optional(number(1, 100)),
  // Optional one-hop load hint for a close variation. No transfer of pace or targets.
  loadFrom: v.optional(key),
  // Coaching metadata tags an exercise, never the athlete. A warm-up drill has
  // its own identity so a timer override for the main lift cannot change it.
  family: v.optional(key),
  prepare: v.optional(v.picklist(['pulse', 'move', 'prime', 'practise'])),
  rehearses: v.optional(list(key, 40, 1)),
  approach: v.optional(v.boolean()),
  floor: v.optional(v.boolean()),
  range: v.optional(v.strictObject({
    area: key, mode: v.picklist(['hold','control']), sideCue:v.optional(line(200))
  })),
  // Deliberately separate from strength. Skill demand affects the format and the day's readiness.
  demand: integer(1, 3),
  // Specificity of a lift as a main sport set, independent of how often the athlete has done it.
  specificity: v.optional(number(0, 1)),
  // A complex uses one load and one clock. Side labels are relative to the athlete.
  complex: v.optional(list(v.strictObject({
    id: key, reps: integer(1, 100), side: v.optional(v.picklist(['first','second']))
  }), 8, 2)),
  // Old logs may not say whether kg refers to one bell or two.
  ambiguous: v.optional(v.boolean(), false)
})
const formatSchema = v.strictObject({
  id: key, name: line(50), roles: list(role, 6, 1), style,
  sequence: v.optional(v.picklist(['warmup', 'range'])),
  perArm: v.optional(v.boolean()),
  work: list(integer(5, 1800), 8, 1),
  repWave: v.optional(list(integer(1, 100), 8, 2)),
  rest: integer(0, 900),
  min: integer(1, 30), max: integer(1, 30),
  stations: integer(1, 6),
  maxMovementDemand: v.optional(integer(1, 3), 3),
  patterns: v.optional(list(key, 12), []), complex: v.optional(v.boolean(), false),
  demand: integer(1, 3),
  pace: v.optional(modifier, 1),
  load: v.optional(modifier, 1),
  instruction: line(180)
})
const slotSchema = v.strictObject({
  role, share: number(0.01, 1), optional: v.optional(v.boolean(), false),
  formats: v.optional(list(key), []), patterns: v.optional(list(key), []),
  transition: integer(0, 600), demand: v.optional(integer(1, 3), 3)
})
const goalSchema = v.strictObject({
  id: key, name: line(48), intent: line(200), priority: number(0, 10), slots: list(slotSchema, 8, 1)
})
// Only the definitions used by this session may travel with it. In particular,
// aliases, historical conventions, references and programming priorities stay local.
export const catalogSchema = v.strictObject({
  movements: list(v.omit(movementSchema, ['aliases','ambiguous','loadFrom']), 200),
  formats: list(formatSchema, 64),
  goal: v.optional(v.pick(goalSchema, ['id','name','intent']))
})
export type Catalog = v.InferOutput<typeof catalogSchema>

const stageSchema = v.strictObject({
  name: line(40), after: integer(0, 100), load: modifier, pace: modifier, volume: modifier,
  rest: modifier, maxDemand: integer(1, 3), effort: integer(1, 10),
  sportSeconds: v.optional(integer(30, 3600)), setSeconds: v.optional(integer(30, 1800)),
  pressSets: v.optional(integer(1, 40)), conditioningSeconds: v.optional(integer(30, 3600))
})
const variantSchema = v.strictObject({
  id: key, name: line(40), load: modifier, pace: modifier, volume: modifier,
  rest: modifier, effortOffset: integer(-5, 3), maxDemand: integer(1, 3)
})
const mixSchema = v.strictObject({
  sport: number(0, 1), strength: number(0, 1), conditioning: number(0, 1)
})
export type Mix = v.InferOutput<typeof mixSchema>
export const mainRoles = ['sport','strength','conditioning'] as const
const coachingSchema = v.strictObject({
  warmupMinutes: integer(6,30), shortWarmupMinutes: integer(6,30), easyWarmupMinutes: integer(3,30),
  pulseSeconds: integer(60,600), prepRest: integer(0,60), rehearsalLoad: number(0.1,0.95),
  approachLoad: v.optional(number(0.1,0.95)), approachEffort: v.optional(integer(1,10)),
  approachMinutes: v.optional(integer(6,30)),
  sportFocusDays: v.optional(integer(7,84)), sportRepeatDays: v.optional(integer(2,28)),
  sportRepeatWeight: v.optional(number(0,10)),
  practiceSeconds: v.optional(integer(30,600)), repsPerSide: v.optional(integer(1,10)),
  rangeMinutes: integer(5,35), rangeRest: integer(0,60), weeklyHoldSeconds: integer(60,900),
  sessionsPerWeek: integer(1,7), holdSeconds: integer(30,120), focusDays: integer(7,84),
  areas: list(v.strictObject({
    id:key, name:line(60), patterns:list(key,12,1), aim:line(200), check:line(300),
    measurement: v.optional(line(60)), warmup:v.optional(list(key,20,1))
  }),20,1),
  skills: list(v.strictObject({
    id:key, name:line(60), priority:list(key,10,1), assistance:list(key,10,1),
    primers:v.optional(list(key,12), []), cue:line(200)
  }),40,1)
})
const policySchema = v.strictObject({
  mix: mixSchema, balance: number(0, 10), balanceWindow: integer(1, 60), balanceDays: integer(1, 365),
  patternSets: number(0.1, 100), sportSpecificity: number(0, 10),
  historyDays: integer(1, 3650), recentDays: integer(1, 90), halfLifeDays: number(0.25, 30),
  scheduledDays: integer(0, 14), referenceDays: integer(1, 730),
  exploration: number(0, 1), repConfidence: number(0, 1), feedbackDays: integer(1, 21), effortTolerance: integer(0, 5), hardRpe: integer(2, 10), minimumCompletion: number(0.1, 1),
  targetDays: v.optional(integer(1, 120), 14), targetSets: v.optional(integer(1, 50), 2),
  autoWeight: number(0, 1), unfamiliar: modifier, highEffort: modifier,
  minLoadSessions: v.optional(integer(1, 100), 2),
  // Only for old sets without the structured training role and target.
  referenceFilters: v.optional(list(v.strictObject({
    name:line(60), phrases:list(line(80),40,1), preparation:v.optional(v.boolean())
  }),20)),
  repeatLoadDays: v.optional(integer(1, 20), 2), maxIncreasePercent: v.optional(number(0, 100), 10),
  transitionStep: integer(1, 60), countdown: integer(0, 60),
  defaultMinutes: integer(5, 240), defaultScale: key, defaultGoal: key,
  maxMinutes: integer(10, 240), minMinutes: integer(5, 120),
  preference: number(0, 10), familiarity: number(0, 10), novelty: number(0, 10),
  recurrence: number(0, 10), overlap: number(0, 10), specificity: number(0, 10),
  planning: number(0, 10), accessoryOverlap: number(0, 10), timeFit: number(0, 10),
  repeatFormat: number(0, 10), coverage: number(0, 10), rackGapPenalty:v.optional(number(0,10),0)
})
export const rulesSchema = v.strictObject({
  coaching: v.optional(coachingSchema),
  movements: list(movementSchema, 400, 1), formats: list(formatSchema, 64, 1), goals: list(goalSchema, 24, 1),
  progressions: list(v.strictObject({ id: key, name: line(60), stages: list(stageSchema, 20, 1) }), 20, 1),
  scales: list(variantSchema, 12, 1), readiness: list(variantSchema, 12, 1),
  policy: policySchema
})
export const referenceSchema = v.strictObject({
  id: key, kg: v.optional(weight), reps: v.optional(integer(1, 200)), rpm: v.optional(number(1, 100)),
  sessions: v.optional(integer(0, 100000)), observedKg: v.optional(weight), limit: v.optional(weight)
})
export const rangeCheckSchema = v.strictObject({
  area: key, day: date, emphasis: v.picklist(['auto','focus','maintain']),
  left: v.optional(number(0,500)), right: v.optional(number(0,500)), note: v.optional(line(240))
})
export type RangeCheck = v.InferOutput<typeof rangeCheckSchema>
export const athleteSchema = v.strictObject({
  version: v.literal(1),
  singles: list(weight, 200), pairs: list(weight, 200), equipment: list(key, 50),
  preferred: list(key, 400), excluded: list(key, 400), unavailableFormats: list(key, 64),
  aliases: v.optional(list(v.strictObject({
    label: line(80), movement: key, title: v.optional(line(80)), kg: v.optional(weight),
    perBell: v.optional(v.boolean(), false)
  }), 200), []),
  references: list(referenceSchema, 400), defaultKg: v.optional(weight), defaultPairKg: v.optional(weight),
  variantLoads: v.optional(v.boolean()), maxIncreasePercent: v.optional(number(0,100)),
  mix: v.optional(mixSchema), exploration: v.optional(number(0, 1)), progression: key, since: date, minutes: integer(5, 240),
  goal: key, scale: key, firstSide: v.picklist(['left', 'right']),
  warmupMinutes: v.optional(integer(6,30)), rangeMinutes: v.optional(integer(5,35)),
  weeklyHoldSeconds: v.optional(integer(60,900)),
  sessionsPerWeek: v.optional(integer(1,7)), mobilityArea: v.optional(key), priorityLift: v.optional(key),
  rangeChecks: v.optional(list(rangeCheckSchema,500)),
  // Overrides are optional so the standard library can evolve without rewriting every profile.
  rules: v.optional(rulesSchema)
})

export const prescriptionSchema = v.strictObject({
  clock: v.optional(v.boolean()), unitReps: v.optional(integer(1, 200)),
  quality: v.optional(v.picklist(['controlled','breaks','form'])),
  workSeconds: v.optional(integer(1,86400)), restSeconds: v.optional(integer(0,86400)),
  movement: key, partOf: v.optional(key), format: key, goal: key, role, style, performed: v.optional(v.boolean()), bells: integer(0, 2),
  kg: v.optional(weight), target: v.optional(number(1, 9999)), rpm: v.optional(number(0.01, 120)),
  side: v.optional(v.picklist(['left', 'right', 'switch'])), effort: integer(1, 10)
})

export type Movement = v.InferOutput<typeof movementSchema>
export type Format = v.InferOutput<typeof formatSchema>
export type Rules = v.InferOutput<typeof rulesSchema>
export type Policy = Rules['policy']
export type Goal = Rules['goals'][number]
export type Slot = Goal['slots'][number]
export type Role = Slot['role']
export type Stage = Rules['progressions'][number]['stages'][number]
export type Athlete = v.InferOutput<typeof athleteSchema>
export type Reference = Athlete['references'][number]
export type Prescription = v.InferOutput<typeof prescriptionSchema>

export type Equipment = Pick<Athlete, 'singles' | 'pairs' | 'equipment'>

export type Request = {
  day: string
  minutes: number
  goal: string
  scale: string
  readiness: string
  seed: number
  focus: string
  format: string
  exclude: string[]
  skipPatterns?: string[]
  rack?: Equipment
  exploration?: number
  warmupMinutes?: number
  rangeMinutes?: number
  mobilityArea?: string
}

export type SetLog = {
  set_label?: string | null
  round_label?: string | null
  reps?: number | null
  duration_s?: number | null
  weight?: number | null
  auto_filled?: boolean
  type?: string | null
  rpe?: number | null
  prescription?: Prescription | null
}
export type Session = {
  id?: string
  title?: string
  planned_workout_id?: string | null
  started_at?: number | null
  finished_at?: number | null
  created_at?: number | null
  rpe?: number | null
  sets: SetLog[]
}
export type CalendarEntry = {
  id: string
  planned_for: number
  title: string
  plan_json?: { rounds?: { sets?: { label?: string, movementId?: string, tasks?: { label?: string, movementId?: string }[] }[] }[] } | null
}
export type History = {
  completed: Session[], planned: CalendarEntry[], now: number,
  omitPlan?: string, completedRevision?: string, dateFor?: (ms:number)=>string
}

// One station may expand to a side pair or several rungs of a time ladder.
export const stationSchema = v.strictObject({
  id: key, kg: v.optional(weight), reps: v.optional(integer(1, 200)), rpm: v.optional(number(1, 100)),
  // A guided flow has a clock for each exercise rather than a single repeated interval.
  seconds: v.optional(integer(5,1800)), passes: v.optional(integer(1,12)),
  // Old clocks use one window with a halfway change. Only new holds opt in.
  separate: v.optional(v.literal(true))
})
export const blockSchema = v.strictObject({
  repWave: v.optional(list(integer(1,100),8,2)),
  role, format: key, cycles: integer(1, 40), work: list(integer(5, 1800), 8, 1),
  rest: integer(0, 900), transition: integer(0, 600),
  stations: list(stationSchema, 18, 1), locked: v.optional(v.boolean(), false)
})
export const sheetSchema = v.strictObject({
  goal: key, effort: integer(1, 10), firstSide: v.picklist(['left', 'right']),
  title: line(120), blocks: list(blockSchema, 12, 1), countdown: integer(0, 60),
  customOrder: v.optional(v.boolean())
})
export type Station = v.InferOutput<typeof stationSchema>
export type Block = v.InferOutput<typeof blockSchema>
export type Sheet = v.InferOutput<typeof sheetSchema>

export const validate = <S extends v.GenericSchema>(schema: S, value: unknown): v.InferOutput<S> => {
  const result = v.safeParse(schema, value, { abortEarly: true })
  if (!result.success) {
    const issue = result.issues[0]
    throw new Error([v.getDotPath(issue), issue.message].filter(Boolean).join(' · '))
  }
  return result.output
}

export const localDate = (time = Date.now()) => {
  const day = new Date(time)
  return new Date(time - day.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
export const dateStamp = (day: string) => Date.parse(validate(date, day))
export function clock(seconds: number) {
  const ms = Math.round(seconds*1000)
  const fraction = ms % 1000
  return Math.floor(ms/60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2,'0') +
    (fraction ? '.' + String(fraction).padStart(3,'0').replace(/0+$/,'') : '')
}
