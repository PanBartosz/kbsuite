import { clock, type Block, type Format, type Movement, type Role, type Station } from './model'
import { openClock } from './profile'
import { interrupted, type Practice } from './history'
import { secondsIn, stationSeconds } from './plan'
import { relevantSkills } from './sequences'
import { referenceFor, exceedsPace, setTarget, sidePlan, liftStage, longerInterval, type Context } from './prescribe'

export function selectionValue(c: Context, m: Movement, role: Role, earlier: Block[]) {
  const ref = referenceFor(c.athlete,c.analysis,m)
  const skills = relevantSkills(c, earlier)
  const overlap = (tags: string[]) => m.patterns.filter(t => tags.includes(t)).length
  if (role === 'sport') {
    const focus = c.analysis.sportFocus
    const priority = focus?.id
    const already = earlier.some(b => b.role === 'sport' && b.stations.some(s => s.id === priority))
    const g = c.rules.coaching
    const visits = c.athlete.sessionsPerWeek ?? g?.sessionsPerWeek ?? 3
    const due = focus?.age !== undefined && focus.age >= Math.max(c.rules.policy.feedbackDays+1,
      (g?.sportRepeatDays ?? 7) - Math.floor(7/visits))
    const returning = due && !c.analysis.recentHard && !ref.info.scheduled ? g?.sportRepeatWeight ?? 0 : 0
    const record = ref.info.practice
    const continuity = record && record.age >= c.rules.policy.feedbackDays && record.status === 'met'
      ? (record.successes < 3 ? 1.8 : .55) : 0
    const sameFamily = earlier.some(b => b.role === 'sport' &&
      b.stations.some(s => m.family && c.movements.get(s.id)?.family === m.family))
    return (m.id === priority && !already ? focus?.chosen ? 12 : returning : 0) + continuity +
      (ref.from === 'history' || ref.from === 'profile' || ref.from === 'import' ? .85 : 0)
      + (m.specificity ?? .5) * 1.6 - (sameFamily ? 5 : 0) - (!ref.kg && m.bells ? 1.2 : 0)
  }
  if (role === 'strength') {
    const technical = ref.info.practice?.status === 'met'
    // The preference bonus is already in frequency(). Applying it a second
    // time here made variations virtually unreachable, even after a hard day.
    return (technical ? .6 : 0) + (ref.kg ? .7 : -1.5)
      - (skills.some(s => s.id === m.family) ? 2 : 0)
  }
  if (role !== 'support' && role !== 'conditioning') return 0
  const direct = skills.reduce((n,skill) => n + Number(overlap(skill.assistance)>0),0)
  const competing = skills.some(skill => skill.priority.includes('grip') && m.patterns.includes('grip') ||
    skill.priority.includes('overhead') && m.patterns.some(t => ['overhead','press'].includes(t)))
  const unresolved = m.bells && !ref.kg ? 1 : 0
  const recovery = role==='support' && !skills.length && m.bells ? 2.5 : 0
  const engine = role === 'conditioning' && m.patterns.some(t => ['legs','aerobic','squat','hinge'].includes(t))
  const specific = skills.some(skill => skill.assistance.length)
  return Math.min(2,direct*1.1) - (specific && !direct ? 1.3 : 0) -
    (competing ? 3 : 0) - unresolved - recovery + (engine ? 1.6 : 0)
}

export function formatValue(c: Context, f: Format, role: Role, selected: Movement[]) {
  const entering = !!c.analysis.stage.setSeconds
  if (role === 'strength' && entering) return f.repWave ? -1 : f.style === 'sets' ? .5 : 0
  if (role === 'sport') {
    const prior = c.analysis.evidence.get(selected[0].id)!.practice
    const repeatable = f.style === 'pace' && f.work.length === 1 && f.rest
    const practice = repeatable ? (entering ? 1.6 : .4) : f.style === 'clock' && entering ? -1.7 : 0
    const brief = f.work.every(time => time < 45) && selected.some(m => sidePlan(m,f) === 'switch')
    const repeat = prior?.format === f.id && (prior.status === 'missed' || prior.successes < c.rules.policy.repeatLoadDays)
    return practice - (brief ? 1.3 : 0) + (repeat ? 1.5 : 0) - (entering && f.stations > 1 ? 2 : 0)
  }
  if (role === 'conditioning') {
    const simple = selected.some(m => m.patterns.some(t => ['aerobic','legs','hinge','squat'].includes(t)))
    const aerobic = selected.some(m => !m.reps && m.patterns.includes('aerobic'))
    const soloReps = f.stations===1 && f.style==='clock' && !f.complex
    const sustained = aerobic && f.stations===1
    const mixed = aerobic && selected.some(m => m.reps && !m.patterns.includes('aerobic'))
    const easy = c.dose.effort <= 5 || c.dose.demand === 1
    return (simple ? .65 : -1.5) + Number(mixed)*(easy ? 1.3 : .5) + Number(sustained)*(easy ? 1.35 : -2.35)
      - (entering && (openClock(f) || f.complex) ? 1.5 : 0)
      - (soloReps && !selected[0].bells ? 4 : 0)
  }
  return 0
}

export function sportTime(block: Block, c: Context) {
  const f = c.formats.get(block.format)!
  const intervals = block.stations.reduce((n,s) => n+(sidePlan(c.movements.get(s.id)!,f) === 'alternate' ? 2 : 1),0)
  return intervals * block.cycles * block.work.reduce((a,b) => a+b,0)
}

// Keep automatic practice long enough to establish a rhythm. In short
// windows a nominal cadence can round down to a single rep on each side.
export function practicePenalty(c: Context, b: Block) {
  const g = c.rules.coaching
  if (b.role !== 'sport' || !g || c.request.format === b.format) return 0
  const f = c.formats.get(b.format)!
  const short = sportTime(b,c) < (g.practiceSeconds ?? 0)
  const sparse = f.style === 'pace' && b.stations.some(s=>{
    const m = c.movements.get(s.id)!
    const minimum = (g.repsPerSide ?? 1)*(sidePlan(m,f)==='switch' ? 2 : 1)
    return b.work.every(t=>setTarget(s,m,t,f)! < minimum)
  })
  return c.rules.policy.coverage * (Number(short)*2 + Number(sparse)*2)
}

function increases(m:Movement, s:Station, last:Practice, b:Block, f:Format) {
  const changes:string[] = []
  if (s.kg && last.kg && s.kg > last.kg) changes.push('more weight')
  if (last.style==='pace') {
    if (exceedsPace(s,m,f,b.work,last.rpm)) changes.push('a faster target pace')
  } else if (s.reps && last.reps && s.reps > last.reps) changes.push('more reps per set')
  if (b.role==='sport' && longerInterval(m,f,b.work,last.longest)) {
    changes.push(m.side==='both' ? 'a longer interval' : 'longer work on one arm')
  }
  return changes
}

// This also applies to a clock received from a partner. A timer with no
// separate rest must offer a longer window or use another format.
export function recoveryMinimum(c:Context, b:Block) {
  if (b.role!=='sport' && b.role!=='strength') return 0
  let minimum = 0
  for (const s of b.stations) {
    const last = c.analysis.evidence.get(s.id)?.practice
    if (!last || last.role!==b.role || last.status==='unverified') continue
    const problem = interrupted(last)
    if (!problem) {
      // If the stage would both shorten rest and raise another target,
      // preserve the recovery interval before considering another lift.
      if (c.analysis.schedule.stages.length < 2 || b.role==='sport' && last.style!=='pace') continue
      if (last.status==='met' && !increases(c.movements.get(s.id)!,s,last,b,c.formats.get(b.format)!).length) continue
    }
    const step = problem ? c.rules.policy.transitionStep : 0
    const rest = b.role==='sport' ? (last.rest ?? 0)+step :
      (last.period ?? 0)+step-Math.min(...b.work)
    minimum = Math.max(minimum,Math.ceil(rest))
  }
  return minimum
}

// A lift can reappear after a longer break in a manually split session.
// Count only that lift, and expand per-arm clocks exactly as in the timer.
function exposure(c:Context, b:Block, m:Movement) {
  const f=c.formats.get(b.format)!
  const sides=sidePlan(m,f)==='alternate' ? 2 : 1
  const sport=b.role==='sport'
  const unit=sport ? Math.min(...b.work) : 1
  const volume=b.cycles*sides*(sport ? b.work.reduce((a,t)=>a+t,0) : b.work.length)
  return { f, sides, volume, step:unit*sides }
}

// Share the comparison between generation, the partner review and the editor.
// A successful exposure allows one more full interval (or a pair) only when
// the other targets do not increase. Splitting a lift never earns another step.
function comparison(c:Context, b:Block, s:Station, previous:Block[]) {
  const last = c.analysis.evidence.get(s.id)?.practice
  if (!last || last.status==='unverified' || last.role!==b.role ||
    c.analysis.schedule.stages.length < 2 && !interrupted(last)) return
  const m=c.movements.get(s.id)!
  const {f,sides,volume,step}=exposure(c,b,m)
  const sport=b.role==='sport'
  const raised=(part:Block, station:Station, format:Format) => {
    const changes=increases(m,station,last,part,format)
    if (sport && last.style==='pace' && last.rest!==undefined && part.rest<last.rest) changes.push('shorter rest')
    if (!sport && last.period && Math.min(...part.work)+part.rest<last.period) changes.push('shorter windows')
    return changes
  }
  const changes=raised(b,s,f)
  let now=volume, allowance=step
  for (const part of previous) {
    if (part.role!==b.role) continue
    const station=part.stations.find(x=>x.id===s.id)
    if (!station) continue
    const other=exposure(c,part,m)
    now+=other.volume
    allowance=Math.min(allowance,other.step)
    for (const change of raised(part,station,other.f)) if (!changes.includes(change)) changes.push(change)
  }
  const before=sport ? last.seconds : last.sets
  const limit=before+(last.status==='met' && !changes.length ? allowance : 0)
  const measure=(amount:number) => sport ? clock(amount)+' of work' :
    amount+(amount===1?' set':' sets')+(sides===2?' across both sides':'')
  return { m, f, last, changes, before, now, limit, measure }
}

function progressionIssue(c:Context,b:Block,previous:Block[]=[]) {
  if (b.role!=='sport' && b.role!=='strength') return
  const rest=recoveryMinimum(c,b)
  if (b.rest < rest) return 'Allow at least '+clock(rest)+' between intervals on this clock. Lengthen the rest or choose another format.'
  for (const s of b.stations) {
    const check=comparison(c,b,s,previous)
    if (!check) continue
    const { m,f,last,changes,before,now,limit,measure }=check
    if (last.status==='missed' && changes.length) {
      return m.name+' · Repeat or ease the last targets before adding '+changes.join(' and ')+'.'
    }
    if (changes.length>1) return m.name+' · This combines '+changes.join(' and ')+'. Change one at a time.'
    if (interrupted(last) && last.style==='pace' && f.style!=='pace') {
      return m.name+' · Keep a paced interval with a full rest after the last technique or recovery issue.'
    }
    if (before && now>limit) {
      return m.name+' · '+measure(now)+' exceeds the current limit of '+measure(limit)+'. '+
        (changes.length ? 'Keep the earlier volume when adding '+changes[0]+'.' : 'Reduce the rounds or shorten the set.')
    }
  }
}

export const withinProgression = (c:Context,b:Block) => !progressionIssue(c,b)

export function progressNote(c:Context,b:Block,s:Station,previous:Block[]=[]) {
  const check=comparison(c,b,s,previous)
  if (!check || doseIssue(c,b,previous)) return
  const {last,changes,now,before,measure}=check
  if (last.status==='missed') {
    if (interrupted(last)) return 'Allow more recovery and recheck technique before building up again.'
    return 'Keep the last targets or ease off. Check the final set before progressing.'
  }
  if (changes.length) {
    const detail=before ? ' Keep this lift at or below '+measure(before)+'.' : ''
    return 'Compared with the last session, this adds '+changes[0]+'.'+detail
  }
  if (before && now>before) return 'Volume rises from '+measure(before)+' to '+measure(now)+'. Keep the last set as controlled as the first.'
}

export function doseIssue(c: Context, b: Block, previous: Block[]) {
  const { stage } = c.analysis
  const issue=progressionIssue(c,b,previous)
  if (issue) return issue
  if (b.role === 'sport') {
    const work = sportTime(b,c)
    const total = work + previous.filter(x=>x.role === 'sport').reduce((n,x)=>n+sportTime(x,c),0)
    if (stage.sportSeconds && total > stage.sportSeconds) {
      return 'Total GS work is '+clock(total)+'. The '+stage.name+' limit is '+clock(stage.sportSeconds)+'. Reduce the rounds or work time.'
    }
    for (const s of b.stations) {
      const m = c.movements.get(s.id)!
      const limit = liftStage(c,m)
      if (limit.setSeconds && Math.max(...b.work)>limit.setSeconds) {
        return m.name+' · Keep each interval at or below '+clock(limit.setSeconds)+' at this stage.'
      }
      if (limit.sportSeconds && total>limit.sportSeconds) {
        // Alternating lifts share one work/rest pattern. A second movement
        // is not a rest interval for the less practised lift in that block.
        if (b.stations.length>1 && work>limit.sportSeconds) {
          return m.name+' · Keep this alternating block at or below '+clock(limit.sportSeconds)+
            ' of GS work for this lift’s stage. Reduce the rounds or separate the lifts.'
        }
        const individual=previous.reduce((sum,x)=>x.role==='sport' && x.stations.some(v=>v.id===s.id) ?
          sum+exposure(c,x,m).volume : sum,exposure(c,b,m).volume)
        if (individual>limit.sportSeconds) {
          return m.name+' · Keep this lift at or below '+clock(limit.sportSeconds)+' of work across all GS blocks.'
        }
      }
      if (s.rpm && b.work.some(t => setTarget(s,m,t,c.formats.get(b.format))! * 60 / t > s.rpm! + 1e-8)) {
        return m.name+' · This interval is too short to match the pace with whole reps. Use a longer interval or a different format.'
      }
    }
  }
  if (b.role === 'strength') {
    const sets = b.cycles*b.work.length
    const earlier = previous.filter(x=>x.role==='strength')
    const total = earlier.reduce((n,x)=>n+x.cycles*x.work.length*x.stations.length,sets*b.stations.length)
    if (stage.pressSets && total>stage.pressSets) {
      return 'Total strength work is '+total+' sets per side. The '+stage.name+' limit is '+stage.pressSets+
        ' across all strength blocks. Reduce the rounds or remove a set.'
    }
    for (const s of b.stations) {
      const m=c.movements.get(s.id)!
      const limit=liftStage(c,m).pressSets
      if (limit && total>limit) {
        const individual=earlier.reduce((n,x)=>n+(x.stations.some(v=>v.id===s.id) ? x.cycles*x.work.length : 0),sets)
        if (individual>limit) return m.name+' · Use at most '+limit+(limit===1?' set':' sets')+
          (m.side==='both' ? '' : ' per side')+' across all strength blocks at this stage.'
      }
    }
  }
  if (b.role === 'conditioning' && stage.conditioningSeconds) {
    const total=previous.reduce((n,x)=>x.role==='conditioning' ? n+secondsIn(x,c) : n,secondsIn(b,c))
    if (total>stage.conditioningSeconds) {
      return 'Conditioning totals '+clock(total)+'. The '+stage.name+' limit is '+clock(stage.conditioningSeconds)+
        ' across all conditioning blocks. Shorten the block or reduce the rounds.'
    }
  }
}

export const respectsDose = (c:Context,b:Block,previous:Block[]) => !doseIssue(c,b,previous)

export function blockPurpose(c: Context, blocks: Block[], b: Block) {
  const f = c.formats.get(b.format)!
  const m = c.movements.get(b.stations[0].id)!
  const skill = c.rules.coaching?.skills.find(s => s.id === m.family)
  if (f.sequence === 'warmup') {
    const main = blocks.filter(x => ['sport','strength','conditioning'].includes(x.role))
    const pulse = b.stations.reduce((time,s)=>time + (c.movements.get(s.id)?.prepare==='pulse' ?
      stationSeconds(s,{...b,rest:0},c) : 0),0)
    const start = pulse ? 'Build warmth over '+clock(pulse)+'. ' : ''
    const motion = main[0]?.stations[0]
    if (!motion) return start+'Explore the range slowly before the holds.'
    const trials = b.stations.map(s=>c.movements.get(s.id)!).filter(m=>m.rehearses)
    const lead = c.movements.get(motion.id)!
    const last = trials.at(-1)
    const order = last?.rehearses?.includes(motion.id) ? 'Rehearse '+lead.name+' last.' : 'Prepare the positions for '+lead.name+'.'
    const note = trials.some(m=>!m.bells) ? ' Check the unloaded movements again before adding weight.' :
      trials.length ? ' Rest after the prescribed reps.' : ''
    return start+order+note
  }
  if (f.sequence === 'range') {
    const focus = b.stations.flatMap(s=>{
      const range = c.movements.get(s.id)!.range
      return range?.mode==='hold' ? [range.area] : []
    })
    return [...new Set(focus)].slice(0,2).map(id=>c.rules.coaching?.areas.find(a=>a.id===id)?.aim)
      .filter(Boolean).join(' ') || f.instruction
  }
  if (b.role === 'support') {
    const skills = relevantSkills(c,blocks)
    const tags = b.stations.flatMap(s=>c.movements.get(s.id)!.patterns)
    const target = skills.find(s=>s.assistance.some(t=>tags.includes(t)))
    if (target) {
      const part = target.assistance.find(t=>tags.includes(t))!
      const quality = ({trunk:'trunk control',pull:'pulling strength',legs:'leg strength',squat:'squat control',hinge:'hip drive',press:'pressing strength'} as Record<string,string>)[part] ?? part
      return 'Build ' + quality + ' to support ' + target.name.toLowerCase() + ' work. Leave enough in reserve to keep each rep clean.'
    }
  }
  if (b.role === 'strength') {
    const afterSport = blocks.slice(0,blocks.indexOf(b)).some(x=>x.role==='sport')
    const order = afterSport ? 'Keep the press submaximal after sport work.' : 'Press while fresh.'
    const pattern = sidePlan(m,f)==='alternate' && b.stations.length===1 && b.work.length===1 && b.cycles>1 ?
      ' Each arm starts every '+clock(2*(b.work[0]+b.rest))+'.' : ''
    return order+pattern+' '+(skill?.cue ?? f.instruction)
  }
  if (b.role === 'sport') {
    const afterPress = blocks.slice(0,blocks.indexOf(b)).some(x=>x.role==='strength')
    const order = afterPress ? 'Keep this technical after pressing. ' : ''
    const cues = b.stations.map(s=>c.movements.get(s.id)!).map(m=>c.rules.coaching?.skills.find(s=>s.id===m.family)?.cue ?? m.cue)
    return order+f.instruction+' '+[...new Set(cues)].join(' ')
  }
  return f.instruction
}
