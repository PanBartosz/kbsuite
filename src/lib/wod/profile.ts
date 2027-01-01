import YAML from 'yaml'
import movements from './movements.json'
import formats from './formats.json'
import presets from './presets.json'
import coaching from './coaching.json'
import {
  athleteSchema, rulesSchema, localDate, validate, type Athlete, type Rules,
  type Movement, type Request, type Format, type Role
} from './model'

function check(test: unknown, message: string): asserts test {
  if (!test) throw new Error(message)
}

function unique(entries: { id: string }[], label: string) {
  check(new Set(entries.map(x => x.id)).size === entries.length, `Duplicate ${label} ID.`)
}

export function checkRules(source: unknown): Rules {
  const r = validate(rulesSchema, source)
  for (const [name, group] of Object.entries(r)) if (Array.isArray(group)) unique(group, name)
  const p = r.policy
  if (r.coaching) {
    if (r.coaching.approachLoad) check(r.coaching.approachLoad > r.coaching.rehearsalLoad,
      'The final trial must be above the first trial and below the working weight.')
    unique(r.coaching.areas, 'mobility area')
    unique(r.coaching.skills, 'skill')
  }
  check(p.minMinutes <= p.defaultMinutes && p.defaultMinutes <= p.maxMinutes, 'Default duration is outside the configured range.')
  check(r.scales.some(s => s.id === p.defaultScale), 'Choose an existing default scale.')
  check(p.defaultGoal === 'auto' || r.goals.some(g => g.id === p.defaultGoal), 'Choose an existing default goal.')
  for (const progression of r.progressions) {
    check(progression.stages.every((s, i, stages) => !i ? s.after === 0 : s.after > stages[i - 1].after),
      'Progression must start at zero and use increasing session counts.')
  }
  for (const m of r.movements) {
    if (m.prepare) check(m.roles.includes('prep'), `${m.name} needs a preparation role.`)
    if (m.roles.some(role=>role==='prep'||role==='mobility') && m.side==='switch' && m.reps) {
      check(m.reps%2===0, `${m.name} needs an even rehearsal target for both sides.`)
    }
    if (m.rehearses) check(m.prepare === 'practise', `${m.name} must be a rehearsal.`)
    if (m.approach) check(!!m.rehearses, `${m.name} needs a lift for the final trial.`)
    if (m.range) check(m.roles.includes('mobility') && !m.bells && !m.reps, `${m.name} needs an unloaded mobility interval.`)
    if (m.range?.sideCue) check(m.range.mode==='hold' && m.side==='switch',
      `${m.name} needs a unilateral static hold to use a separate side cue.`)
    check(m.bells !== 2 || m.side === 'both', `${m.name} needs both hands.`)
    check(!m.rpm || !!m.reps, `${m.name} needs a rep target for a timed station.`)
    check(m.counter === 'disabled' || !!m.reps, `${m.name} is timed. Disable counting or add a rep target.`)
    if (m.loadFrom) {
      const source = r.movements.find(item => item.id === m.loadFrom)
      check(source && source !== m && m.bells && !m.complex && !source.complex &&
        source.bells === m.bells && source.patterns.some(pattern => m.patterns.includes(pattern)),
        `${m.name} needs a related lift with the same bell count.`)
    }
    if (m.complex) {
      check(m.counter === 'disabled' && m.reps && !m.rpm && m.side !== 'switch',
        `${m.name} needs a pass count, whole intervals and manual scoring.`)
      const balance = new Map<string, number>()
      for (const step of m.complex) {
        const part = r.movements.find(item => item.id === step.id)
        check(part && !part.complex && part.reps, `Choose a rep-based movement for ${m.name} / ${step.id}.`)
        check(part.bells === m.bells && part.demand <= m.demand, `Check the bell count and skill demand of ${m.name}.`)
        const needsSide = m.side === 'both' && part.side !== 'both'
        check(needsSide === !!step.side, `Check the side order of ${m.name} / ${step.id}.`)
        if (step.side) balance.set(step.id, (balance.get(step.id) ?? 0) + (step.side === 'first' ? 1 : -1) * step.reps)
      }
      check([...balance.values()].every(value => !value), `Balance both sides in ${m.name}.`)
    }
  }
  for (const f of r.formats) {
    if (f.perArm) check(f.style === 'pace' && f.stations === 1 && f.roles.every(role => role === 'sport'),
      'One interval per arm needs a single paced sport movement.')
    if (f.sequence) check(f.style === 'flow' && f.work.length === 1 && f.roles.length === 1 &&
      f.roles[0] === (f.sequence === 'warmup' ? 'prep' : 'mobility') && f.min === 1 && f.max === 1,
      'A guided flow uses one pass and one role.')
    check(f.min <= f.max, `${f.name} needs a valid set range.`)
    if (f.repWave) check(!f.complex && (f.style === 'sets' || f.style === 'clock') &&
      f.work.length === f.repWave.length && new Set(f.repWave).size > 1,
      'Rep ladders need different steps, one for each work interval.')
    if (f.complex) check(f.stations === 1 && (f.style === 'sets' || f.style === 'clock'),
      'A complex needs its own set or clock window.')
    if (openClock(f)) {
      check(f.work.length === 1 && f.rest === 0, 'Open circuits use one clock without fixed breaks.')
      check(f.style !== 'amrap' || f.min === 1 && f.max === 1, 'An AMRAP has a single time limit.')
    }
    check(!['flow','clock'].includes(f.style) || f.rest === 0, 'A continuous clock has no extra rest.')
  }
  for (const g of r.goals) {
    check(g.id !== 'auto' && g.slots.some(s => !s.optional), 'Name the goal and require at least one block.')
    for (const slot of g.slots) {
      check(slot.formats.every(id => r.formats.some(f => f.id === id && f.roles.includes(slot.role))),
        `Check the allowed formats for ${g.name} / ${slot.role}.`)
      check(r.formats.some(f => f.roles.includes(slot.role)), `No formats for ${slot.role}.`)
    }
  }
  return r
}

// Each step has its own identity in the timer. Derive stock trials from the
// existing technique drills once. An exported profile can edit them individually.
const mainLifts = new Set(movements.filter(m => m.roles.includes('sport') || m.roles.includes('strength')).map(m => m.id))
const finalTrials = movements.flatMap(m => {
  const rehearses = m.rehearses?.filter(id => mainLifts.has(id))
  if (!m.reps || !m.bells || !rehearses?.length) return []
  const name = m.name.replace(/^Light /,'').replace(/ rehearsal$/,'')
  return [{ ...m, id:'approach-' + m.id.replace(/^drill-/,''), approach:true, rehearses,
    name:name.charAt(0).toUpperCase()+name.slice(1)+' build-up', reps:m.reps/2,
    cue:m.cue + ' Check the first rep. Rest for the remaining time.' }]
})
const finalCheck = {
  id:'final-check', name:'Unloaded technique check', roles:['prep'], patterns:['trunk'],
  bells:0, side:'both', counter:'disabled', demand:1, prepare:'practise', approach:true, rehearses:[...mainLifts],
  cue:'Walk through the opening lift without weight. Check your stance and breathing, then rest before the work set.'
}
export const standard = checkRules({ ...presets, movements:[...movements, ...finalTrials, finalCheck], formats, coaching })

export function blankProfile(day = localDate(), rules = standard): Athlete {
  return {
    version: 1, since: day, progression: rules.progressions[0].id,
    singles: [], pairs: [], equipment: [], preferred: [], excluded: [], unavailableFormats: [],
    references: [], aliases: [], minutes: rules.policy.defaultMinutes, scale: rules.policy.defaultScale,
    goal: rules.policy.defaultGoal, firstSide: 'right'
  }
}

export function readProfile(source: unknown): Athlete {
  const athlete = validate(athleteSchema, source)
  const rules = athlete.rules ? checkRules(athlete.rules) : standard
  check(rules.progressions.some(p => p.id === athlete.progression), 'Unknown progression.')
  check(rules.scales.some(s => s.id === athlete.scale), 'Unknown scale.')
  check(athlete.goal === 'auto' || rules.goals.some(g => g.id === athlete.goal), 'Unknown training goal.')
  check(athlete.minutes >= rules.policy.minMinutes && athlete.minutes <= rules.policy.maxMinutes,
    `Choose ${rules.policy.minMinutes}–${rules.policy.maxMinutes} minutes.`)
  unique(athlete.references, 'reference')
  const known = new Set(rules.movements.map(m => m.id))
  if (athlete.priorityLift) check(rules.movements.some(m => m.id === athlete.priorityLift && m.roles.includes('sport')),
    'Choose a sport movement for the priority lift.')
  if (athlete.mobilityArea) check(rules.coaching?.areas.some(a => a.id === athlete.mobilityArea),
    'Choose a mobility focus from your current rules.')
  if (athlete.rangeChecks) {
    unique(athlete.rangeChecks.map(x=>({id:x.area+'/'+x.day})),'range check')
    for (const x of athlete.rangeChecks) {
      const area = rules.coaching?.areas.find(a=>a.id===x.area)
      check(area,'Choose an existing mobility area for the range check.')
      check(area.measurement || x.left===undefined && x.right===undefined, 'This range check uses a note instead of distances.')
      check(x.note || x.left!==undefined || x.right!==undefined,'Add an observation or a distance for the range check.')
    }
  }
  for (const id of [...athlete.preferred, ...athlete.excluded, ...athlete.references.map(r => r.id), ...athlete.aliases.map(r => r.movement)]) {
    check(known.has(id), `Unknown movement “${id}”.`)
  }
  check(athlete.unavailableFormats.every(id => rules.formats.some(f => f.id === id)), 'Unknown format.')
  athlete.singles = sizes([...athlete.singles, ...athlete.pairs])
  athlete.pairs = sizes(athlete.pairs)
  return athlete
}

export const requestFor = (athlete: Athlete, day = localDate(), seed = 0): Request => ({
  goal: athlete.goal, day, minutes: athlete.minutes, scale: athlete.scale,
  exploration: athlete.exploration ?? (athlete.rules ?? standard).policy.exploration,
  ...(athlete.warmupMinutes ? { warmupMinutes: athlete.warmupMinutes } : {}),
  ...(athlete.rangeMinutes ? { rangeMinutes: athlete.rangeMinutes } : {}),
  ...(athlete.mobilityArea ? { mobilityArea: athlete.mobilityArea } : {}),
  readiness: (athlete.rules ?? standard).readiness[0].id, seed, focus: '', format: '', exclude: []
})

export const sizes = (items: number[]) => [...new Set(items)].sort((a, b) => a - b)

// Supports exact lists, continuous ranges and adjustable bells, e.g. 8-20/2, 24, 27.5.
export function readSizes(input: string) {
  const values: number[] = []
  for (const token of input.trim().split(/[,;\s]+/).filter(Boolean)) {
    const match = /^(\d+(?:\.\d+)?)(?:[-–](\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?)?$/.exec(token)
    const start = Number(match?.[1])
    const end = Number(match?.[2] ?? start)
    const step = Number(match?.[3] ?? 1)
    if (!match || !(start >= 0.1 && start <= end && end <= 500 && step >= 0.1 && step <= 500) ||
        (end - start) / step > 199 || values.length > 200) {
      throw new Error(`Check “${token}”. Use kg separated by commas or ranges like 8-24/2.`)
    }
    for (let i = 0; start + step * i <= end + 1e-8; ++i) values.push(+(start + step * i).toFixed(3))
  }
  return sizes(values)
}

export function parseDocument(text: string) {
  if (text.length > 256000) throw new Error('Keep the configuration under 256,000 characters.')
  return YAML.parse(text, { maxAliasCount: 0, schema: 'core' })
}

export const writeDocument = (value: unknown) =>
  YAML.stringify(value, { lineWidth: 0, aliasDuplicateObjects: false, nullStr: 'null' })

export const bellsFor = (athlete: Athlete, movement: Movement) =>
  movement.bells === 1 ? athlete.singles : movement.bells === 2 ? athlete.pairs : []

export function openClock(f: Format) { return f.style === 'amrap' || f.style === 'task' }

export function weightLimit(athlete: Athlete, movement: Movement) {
  const cap = (id: string) => athlete.references.find(r => r.id === id)?.limit ?? Infinity
  return Math.min(cap(movement.id), ...movement.complex?.map(step => cap(step.id)) ?? [])
}

export function allowed(m: Movement, athlete: Athlete, exclude: string[] = []) {
  const valid = (item: Movement) => !athlete.excluded.includes(item.id) && !exclude.includes(item.id)
    && item.equipment.every(e => athlete.equipment.includes(e))
  if (m.complex) {
    const { movements } = athlete.rules ?? standard
    if (m.complex.some(step => !valid(movements.find(v => v.id === step.id)!))) return false
  }
  return valid(m)
    && (!m.bells || bellsFor(athlete, m).some(kg => kg <= weightLimit(athlete,m)))
}

export function matches(m: Movement, role: Role, f: Format) {
  if (!m.roles.includes(role) || !f.roles.includes(role)) return false
  if (m.prepare === 'practise' && f.sequence !== 'warmup') return false
  if (!!m.complex !== f.complex || (f.patterns.length && !m.patterns.some(p => f.patterns.includes(p)))) return false
  if (m.demand > f.maxMovementDemand || (f.style === 'clock' || f.repWave) && !m.reps) return false
  if (f.perArm && m.side !== 'switch') return false
  if (f.style === 'pace' && (!m.rpm || m.side === 'alternate')) return false
  if (openClock(f) && (!m.reps || m.side === 'alternate')) return false
  return true
}
