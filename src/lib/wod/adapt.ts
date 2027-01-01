import type { Block, Movement, Sheet, Station } from './model'
import { clone } from './edit'
import { checkSheet, secondsIn, titleFor } from './plan'
import { alternatives, minimumPace, prescribe, separateHold, type Context } from './prescribe'
import { alignedTrial } from './sequences'
import { doseIssue } from './coaching'

export type Adjustment = {
  key: string
  blockIndex: number
  before: Station
  after: Station
  replacements: Movement[]
}
export type Adjustments = {
  changes: Adjustment[]
  warnings: string[]
  issues: string[]
  result: Sheet
}

// One interval for each side cannot fit a shared clock with just one interval.
// Match the actual work (including a timed hold or a complex) before comparing
// movement patterns. A matching tag alone cannot justify switching disciplines.
export function sameClockSwaps(c: Context, block: Block, index: number) {
  const original = c.movements.get(block.stations[index].id)!
  const overlap = (m: Movement) => m.patterns.filter(t => original.patterns.includes(t)).length
  const score = (m: Movement) => {
    const common = overlap(m)
    const similarity = common / (original.patterns.length + m.patterns.length - common)
    return similarity * 4 + Number(m.side === original.side) * 0.3 + Number(m.bells === original.bells) * 0.15
      + Number(c.athlete.preferred.includes(m.id)) * 0.1
  }
  return alternatives(c, block, index)
    .filter(m => m.id !== original.id && (m.side === 'alternate') === (original.side === 'alternate') &&
      (!original.range || m.side === original.side) &&
      (!block.stations[index].separate || separateHold(m)) &&
      (block.role !== 'sport' || !original.family || m.family === original.family) &&
      !!m.reps === !!original.reps && !!m.complex === !!original.complex &&
      m.demand <= original.demand && overlap(m) > 0)
    .sort((a,b) => score(b) - score(a) || a.name.localeCompare(b.name))
}

// The current WOD supplies the timer, not the recipient's capacity. Only
// propose changed targets. The caller must display substitutions for review.
export function matchClock(c: Context, source: Sheet, choices: Record<string,string> = {}): Adjustments {
  const result = clone(source)
  const changes: Adjustment[] = [], warnings: string[] = [], issues: string[] = []
  result.effort = Math.min(source.effort, c.dose.effort)
  if (result.blocks.some(b => b.locked)) warnings.push('Locked blocks keep their original movements, weights and targets.')
  else result.firstSide = c.athlete.firstSide
  // Personalize the work before choosing drills for the resulting lifts.
  const order = Array.from(result.blocks.entries()).sort(([,a],[,b]) =>
    Number(a.role === 'prep') - Number(b.role === 'prep'))
  for (const [i, block] of order) {
    if (block.locked) continue
    const letter = String.fromCharCode(i + 65)
    const f = c.available.find(item => item.id === block.format)
    if (!f) {
      issues.push(letter + ' · ' + c.formats.get(block.format)!.name + ' is outside your settings. Review this block or change its format.')
      continue
    }
    for (const [j, before] of block.stations.entries()) {
      const key = letter + '.' + (j + 1)
      const m = c.movements.get(before.id)!
      if (f.sequence === 'warmup' && m.rehearses) {
        const after = alignedTrial(c,result.blocks,block,j,false)
        if (!after) {
          issues.push(key + ' · No suitable rehearsal for the new lifts. Choose a preparation drill for this timer.')
        } else if (before.id !== after.id || before.kg !== after.kg || before.reps !== after.reps) {
          changes.push({ key, blockIndex:i, before, after, replacements:[] })
          block.stations[j] = after
        }
        continue
      }
      const keep = c.usable.some(move => move.id === m.id)
      const options = keep ? [] : sameClockSwaps(c,block,j)
      const next = keep ? m : options.find(option => option.id === choices[key]) ?? options[0]
      if (!next) {
        issues.push(key + ' · No matching swap for ' + m.name + ' on this clock. Edit the block or review your equipment.')
        continue
      }
      const after = f.sequence && keep ? { ...before } : prescribe(c,next,f)
      if (f.sequence) {
        after.seconds = before.seconds
        if (before.separate) after.separate = true
        if (before.passes) after.passes = before.passes
      }
      // Respect any deliberate reduction in targets on the shared template.
      if (keep && before.reps && after.reps) after.reps = Math.min(before.reps, after.reps)
      if (before.rpm && after.rpm) {
        after.rpm = Math.min(before.rpm, after.rpm)
        if (after.rpm + 1e-8 < minimumPace(next,f,block.work)) {
          issues.push(key+' · This interval is too short for balanced reps at your pace. Choose a longer interval or work one arm at a time.')
        }
      }
      if (next.bells && !after.kg) warnings.push(key + ' · Choose a working weight for ' + next.name + ' after warming up.')
      if (!keep || before.kg !== after.kg || before.reps !== after.reps || before.rpm !== after.rpm) {
        block.stations[j] = after
        changes.push({ key, blockIndex:i, before, after, replacements: options })
      }
    }
    if (secondsIn(block,c) !== secondsIn(source.blocks[i],c)) issues.push(letter + ' · A substitution would change the timer.')
  }
  // A locked block keeps its clock, but it still spends the recipient's
  // allowance. Check the final order after all substitutions are known.
  for (const [i,block] of result.blocks.entries()) {
    const issue=doseIssue(c,block,result.blocks.slice(0,i))
    if (issue) warnings.push(String.fromCharCode(i+65)+' · '+issue)
  }
  changes.sort((a,b)=>a.key.localeCompare(b.key,'en',{numeric:true}))
  if (source.title === titleFor(source.goal,source.blocks,c)) result.title = titleFor(result.goal,result.blocks,c)
  return { changes, warnings, issues, result:checkSheet(result,c.rules) }
}
