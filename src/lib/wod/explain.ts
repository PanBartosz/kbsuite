import { clock, type Block, type Movement, type Sheet, type Station } from './model'
import { loadPrescription, referenceFor, setTarget, sidePlan, type Context } from './prescribe'
import { secondsPerSide, stepReps } from './plan'
import { rehearsalFor } from './sequences'
import { bellsFor } from './profile'

export const mark = (i: number, j: number) => String.fromCharCode(i+65) + '.' + (j+1)
export function weightText(m: Movement, s: Pick<Station,'kg'>) {
  return m.bells ? m.bells + ' × ' + (s.kg ? s.kg + ' kg' : 'Open') : ''
}

export function targetText(c: Context, b: Block, station: Station) {
  const m = c.movements.get(station.id)!
  const f = c.formats.get(b.format)!
  const side = sidePlan(m,f,station)
  const each = side !== 'both'
  if (f.sequence && station.seconds) {
    const length = station.seconds / (side === 'switch' ? 2 : 1)
    return (station.passes ? station.passes + ' × ' : '') + clock(length) + (each ? ' / side' : '')
  }
  if (!station.rpm && !station.reps) return b.work.map(clock).join(' → ') + (each ? ' / side' : '')
  const counts = b.work.map((t,i) => stepReps(b,station,m,i) ?? setTarget(station,m,t,f)!)
  const values = counts.map(n=>side === 'switch' ? n / 2 : n)
  return values.join(' → ') + (m.complex ? ' passes' : ' reps') + (each ? ' / side' : '')
}

const decimal = (n: number) => +n.toFixed(3)
const kg = (n: number) => decimal(n) + ' kg'
const pct = (n: number) => decimal(n*100) + '%'

// Report the actual station first. A working reference can only appear
// inside its calculation, and suggestions can differ after a manual edit.
export function explainWeight(c: Context, sheet: Sheet, b: Block, s: Station) {
  const m = c.movements.get(s.id)!
  const f = c.formats.get(b.format)!
  const actual = weightText(m,s)
  const lines: string[] = []
  let suggested: number | undefined
  if (m.rehearses) {
    const trial = rehearsalFor(c,m,sheet.blocks)
    if (trial.linked?.kg && trial.factor) {
      const exercise = c.movements.get(trial.linked.id)!
      lines.push(exercise.name + ' in this session uses ' + weightText(exercise,trial.linked) +
        (m.approach ? '. The final trial uses up to ' : '. The light trial uses up to ') + pct(trial.factor) + ' of that load per bell.')
    } else lines.push('No matching working weight in this session. Use an unloaded trial or choose a light bell manually.')
    suggested = trial.kg
  } else {
    const result = loadPrescription(c,m,f)
    const {ref, loadFactors, movementFactor, formatFactor, proposed, ceiling} = result
    suggested = f.sequence ? undefined : result.kg
    if (ref.kg && proposed && ceiling) {
      const source = ref.relatedMovement ? 'estimate from ' + ref.relatedMovement :
        ref.from === 'recent WOD' ? 'already adjusted in a previous WOD' :
        ref.from === 'default' ? 'general profile default' :
        ref.from === 'profile' ? 'working weight set in your profile' :
        ref.from === 'import' ? 'imported training reference' : 'logged working weights'
      lines.push('Reference per bell · ' + kg(ref.kg) + ' (' + source + ').')
      const factors = [
        ...loadFactors.map(item=>pct(item.factor)+' '+item.name.toLowerCase()),
        formatFactor !== 1 && pct(formatFactor) + ' ' + f.name.toLowerCase(),
        movementFactor !== 1 && pct(movementFactor) + ' unfamiliar movement'
      ].filter(Boolean)
      if (factors.length) lines.push(kg(ref.kg) + ' × ' + factors.join(' × ') + ' = ' + kg(proposed) + '.')
      if (ceiling < proposed) {
        const reason = ceiling === ref.limit ? 'your weight limit' :
          ceiling === ref.info.loweredKg ? 'a lighter weight recorded in training' :
          ref.info.practice?.quality==='form' ? 'your technique review of this lift' : 'the last comparable training load'
        lines.push('Capped at ' + kg(ceiling) + ' by ' + reason + '.')
        if (ceiling === result.progressionCap) {
          const n=c.rules.policy.repeatLoadDays
          if (result.limitReason==='repeat') lines.push('Verified at this weight on ' + ref.info.practice!.loadDays +
            ' of ' + n + ' required ' + (n===1?'day.':'days.'))
          if (result.limitReason==='gap') lines.push('The next size (' + kg(result.nextSize!) + ') exceeds your ' +
            result.maxIncrease+'% limit for automatic increases. Choose a larger step manually in Session or review Profile → Training.')
          if (result.limitReason==='duration') lines.push('A longer uninterrupted interval already increases the demand on each arm.')
          if (result.limitReason==='role') lines.push('A result in a different type of block does not qualify this exercise for an increase.')
          if (result.limitReason==='feedback') lines.push('The previous session did not confirm every interval at the intended effort.')
        }
      }
      if (!suggested) {
        const sizes = bellsFor(c.athlete,m)
        const needed = m.bells===2 ? 'pair' : 'single bell'
        lines.push(sizes.length ? 'The lightest available ' + needed + ' is above ' + kg(ceiling) + ' per bell.' :
          'No matching ' + needed + ' in today’s equipment.')
      } else if (suggested < ceiling - 1e-8) {
        lines.push('Rounded down to the closest available ' + (m.bells===2 ? 'pair' : 'bell') + '.')
      }
      if (ref.from === 'history') {
        const { loadSessions, loadRange } = ref.info
        const range = loadRange && loadRange[0] !== loadRange[1] ?
          ' Session medians ranged from '+kg(loadRange[0])+' to '+kg(loadRange[1])+'.' : ''
        lines.push('Weighted median from '+loadSessions+' working '+(loadSessions===1?'session.':'sessions.')+range)
      }
    } else lines.push('There is no usable reference for this lift and bell count. Set a working weight in your profile or choose one after warming up.')
    if (ref.info.skipped.size) {
      const tags = [...ref.info.skipped].map(([reason,n])=>reason+' ('+n+(n===1?' set)':' sets)'))
      lines.push('Left out of the historical estimate · '+tags.join(' · ')+'.')
    }
  }
  const last = c.analysis.evidence.get(m.id)?.practice
  if (last && last.role===b.role) {
    const details = [last.kg && kg(last.kg)+' per bell (median)',
      b.role==='sport' && last.seconds && clock(last.seconds)+' logged in work intervals',
      last.longest && last.style==='pace' && clock(last.longest)+' longest uninterrupted interval'+(m.side==='both'?'':' per arm'),
      last.rest && clock(last.rest)+' planned rest',
      last.style!=='pace' && !last.rest && last.period && clock(last.period)+' planned windows']
    const stats = details.filter(Boolean).join(' · ')
    lines.push('Previous '+(b.role==='sport'?'sport':'strength')+' work · '+recentResult(c,m)+(stats?' · '+stats:'')+'.')
  }
  const different = suggested !== s.kg
  if (different) lines.push('Your session keeps ' + actual + (b.locked ? ' in a locked block' : '') +
    '. Recalculating for today would give ' + weightText(m,{kg:suggested}) + '.')
  if (m.bells === 2 && s.kg) lines.push('Timer and history use the combined ' + kg(s.kg*2) + ' for both bells.')
  return { actual, suggested, different, lines }
}

export function recentResult(c: Context, m: Movement) {
  const ref = referenceFor(c.athlete,c.analysis,m)
  const last = ref.info.practice
  if (!last) return ref.sessions ? ref.sessions + ' matched session' + (ref.sessions===1?'':'s') : 'No recorded sets'
  const ago = last.age === 0 ? 'today' : last.age === 1 ? 'yesterday' : last.age + ' days ago'
  const result = last.quality==='form' ? 'Technique faded' : last.quality==='breaks' ? 'Needed extra rest' :
    last.status === 'met' ? last.quality==='controlled' ? 'Controlled with planned rest' : 'Targets met' :
    last.status === 'missed' ? 'Missed target or high effort' : 'Incomplete feedback'
  return result + ' ' + ago + ' · ' + last.sets + (last.sets===1 ? ' set' : ' sets')
}

export function holdTotals(c: Context, sheet: Sheet) {
  const areas = new Map<string,number>()
  for (const b of sheet.blocks) {
    if (b.role !== 'mobility') continue
    for (const s of b.stations) {
      const m = c.movements.get(s.id)!
      if (m.range?.mode !== 'hold') continue
      const time = b.work.reduce((n,t)=>n+secondsPerSide(s,m,t),0) * b.cycles
      const key = m.range.area
      areas.set(key,(areas.get(key) ?? 0)+time)
    }
  }
  return [...areas].map(([key,seconds])=>({
    key,seconds,area:c.rules.coaching?.areas.find(a=>a.id===key),
    log:c.analysis.mobility.get(key)
  }))
}
