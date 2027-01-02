<script lang="ts">
  import { clock, type Sheet } from '../model'
  import { liftStage, roles, type Context } from '../prescribe'
  import { blockPurpose, doseIssue, sportTime, progressNote } from '../coaching'
  import { isMain, mobilityTarget } from '../sequences'
  import { explainWeight, holdTotals, mark, recentResult, targetText } from '../explain'
  import { rangeStatus, observation, emphasisNames, sideTime } from '../mobility'
  import WeeklyTime from './WeeklyTime.svelte'
  import { notesFor } from '../generate'
  import { secondsIn } from '../plan'
  import { openClock } from '../profile'

  let { ctx, sheet, onReview, onAdjust }: { ctx: Context, sheet: Sheet, onReview:(area:string)=>void, onAdjust:(label:string)=>void } = $props()
  const a = $derived(ctx.analysis)
  const coaching = $derived(ctx.rules.coaching)
  const selected = $derived(sheet.blocks.flatMap((b,i)=>b.stations.flatMap((s,j)=>{
    const m = ctx.movements.get(s.id)!
    if (!m.bells) return []
    return [{b,s,m,label:mark(i,j),decision:explainWeight(ctx,sheet,b,s)}]
  })).sort((x,y)=>Number(!!x.m.rehearses)-Number(!!y.m.rehearses)))
  const areas = $derived(holdTotals(ctx,sheet))
  const notes = $derived(notesFor(ctx,sheet).slice(1))
  const pct = (n: number) => Math.round(n * 100) + '%'
  const sport = $derived(sheet.blocks.filter(b=>b.role==='sport').reduce((n,b)=>n+sportTime(b,ctx),0))
</script>

<div class="notes">
  {#if selected.length}
    <section>
      <header>
        <h3>Weights in this session</h3>
        <span>Bell count × kg per bell</span>
      </header>
      <p>These are the weights sent to the timer. Expand a row to see how the suggestion was calculated.</p>
      {#each selected as {b,s,m,label,decision}}
        <div class="load-entry" data-load={label}>
          <details>
            <summary>
              <i class="ri-arrow-right-s-line" aria-hidden="true"></i>
              <span class="code" style:color={'var(--phase-'+b.role+')'}>{label}</span>
              <span class="name">{m.name}</span>
              <span class="target">
                {targetText(ctx,b,s)}
                {#if m.rehearses && s.reps}
                  <small>{m.side==='switch' ? s.reps/2+' reps / side' : s.reps===1 ? '1 rep' : s.reps+' reps'}</small>
                {/if}
              </span>
              <strong>{decision.actual}</strong>
            </summary>
            <div class="calculation">
              {#each decision.lines as line}
                <p>{line}</p>
              {/each}
            </div>
          </details>
          <button class="icon" aria-label={'Adjust '+label+' weight'} title="Edit in Session" onclick={()=>onAdjust(label)}>
            <i class="ri-pencil-line" aria-hidden="true"></i>
          </button>
        </div>
      {/each}
    </section>
  {/if}
  <section class="purpose">
    <header>
      <h3>How the blocks fit together</h3>
      <span>{a.stage.name} · RPE {sheet.effort}/10</span>
    </header>
    {#each sheet.blocks as b,i}
      {const previous = $derived(sheet.blocks.slice(0,i))}
      {const issue = $derived(doseIssue(ctx,b,previous))}
      <div class="entry">
        <h4><span class="code" style:color={'var(--phase-'+b.role+')'}>{String.fromCharCode(i+65)}</span> {b.role==='prep' && ctx.formats.get(b.format)?.sequence==='warmup'?'Warm-up':roles[b.role]}</h4>
        <strong>{clock(secondsIn(b,ctx))}</strong>
        <div>
          <p>{blockPurpose(ctx,sheet.blocks,b)}</p>
          {#if issue}<p class="alert-note">{issue}</p>{/if}
          {#if isMain(b.role)}
            {#each b.stations as s}
              {const m = $derived(ctx.movements.get(s.id)!)}
              {const stage = $derived(liftStage(ctx,m))}
              {const comparison = $derived(progressNote(ctx,b,s,previous))}
              <p class="history-note">
                <b>{m.name}</b> · {recentResult(ctx,m)}{ctx.athlete.preferred.includes(s.id)?' · preferred':''}{ctx.athlete.priorityLift===s.id?' · priority':''}
                {#if stage!==a.stage} · working at {stage.name.toLowerCase()} for this lift{/if}
                {#if comparison}<br/>{comparison}{/if}
              </p>
            {/each}
          {/if}
        </div>
      </div>
    {/each}
    <div class="guidance">
      {#if sport}
        <p><b>{clock(sport)} in GS intervals</b>{a.stage.sportSeconds ? ' of a '+clock(a.stage.sportSeconds)+' stage limit' : ''}. Rest is separate. Stop the set if you lose the rack, rhythm or fixation.</p>
      {/if}
      {#if a.sportFocus && ctx.movements.has(a.sportFocus.id)}
        {const focus = $derived(a.sportFocus)}
        <p><b>{focus.chosen?'Your GS priority':'Recurring GS lift'} · {ctx.movements.get(focus.id)?.name}</b>
          {focus.count} confirmed {focus.count===1?'day':'days'} in this practice block.
          {#if !focus.chosen}The first confirmed primary lift gets priority again after a gap. Set another lift in Profile → Training.{/if}
        </p>
      {/if}
      {#each notes as note}<p>{note}</p>{/each}
      {#if a.schedule.stages.length>1}
        <p>To progress a lift, record its weight, check the rep counts and rate the whole session. Missed targets or a higher effort hold back the next step.</p>
      {/if}
      {#if sheet.blocks.some(b=>openClock(ctx.formats.get(b.format)!))}
        <p>For an open circuit, log full rounds and extra reps. The camera cannot infer station changes.</p>
      {/if}
    </div>
  </section>
  {#if areas.length}
    <section>
      <header><h3>Mobility practice</h3><span>Static holds per side</span></header>
      <p>Only confirmed holds count toward the last seven days. The plan, active drills, transitions and easy walking are separate.</p>
      <div class="ranges">
        <div class="range columns"><span>Focus</span><span>Planned</span><span>Last 7 days</span></div>
        {#each areas as {key,area,seconds,log}}
          <div class="range">
            <strong>{area?.name ?? key}</strong>
            <b>{clock(seconds)}</b>
            <span>{sideTime(log)}</span>
          </div>
        {/each}
      </div>
      {#if coaching}
        {const dose = $derived(mobilityTarget(ctx))}
        <p>{areas[0].area?.name ?? 'Your main focus'} has a working target of {clock(dose.weekly)} per side each week across {dose.visits} planned {dose.visits===1?'session':'sessions'}. Stay in a gentle, pain-free range and log what you completed.</p>
        {#if dose.visits*areas[0].seconds < dose.weekly}
          <p>At today’s dose, {dose.visits} such {dose.visits===1?'session gives':'sessions give'} {clock(dose.visits*areas[0].seconds)} per side.
            {#if dose.visits*dose.passes*dose.perSide < dose.weekly}
              Review the weekly target and frequency in Profile → Training. There’s no need to make it up in one session.
            {:else}
              You can reserve more practice time in Warm-up & mobility.
            {/if}
          </p>
        {/if}
        {#each areas as {key,area,log}}
          {#if area}
            {const status = $derived(rangeStatus(a,key,coaching.focusDays))}
            <details class="fold">
              <summary>{area.name} · {status.due?'recheck due':status.check || log?'review in '+status.remaining+(status.remaining===1?' day':' days'):'record a baseline'}</summary>
              <p>{area.check}</p>
              {#if log}
                <WeeklyTime {log} target={dose.weekly}/>
                <p>Bars show the shorter side against the weekly practice target. Only a separate check can show a change in range.</p>
              {/if}
              {#if status.check}
                <p><b>{status.check.day}</b> · {observation(status.check)}{!status.due?' · '+emphasisNames[status.check.emphasis]:''}</p>
              {/if}
              <button type="button" class="link" onclick={()=>onReview(key)}>Record a check in Profile <i class="ri-arrow-right-line" aria-hidden="true"></i></button>
            </details>
          {/if}
        {/each}
      {/if}
    </section>
  {/if}
  <section>
    <header><h3>Training balance</h3><span>{a.sessions} {a.sessions===1?'session':'sessions'} checked · {a.rated} with RPE</span></header>
    <p>{a.mix.size ? 'Last '+a.mix.size+' sessions with main lifts or conditioning. One session can include multiple blocks.' : 'No recent sport, strength or conditioning sessions in the balance window.'}
      {ctx.request.goal==='auto'?'The adaptive mix favours less frequent blocks.':'Your chosen goal takes priority.'}</p>
    {#each a.mix.roles as entry}
      <div class="balance">
        <b>{roles[entry.role]}</b>
        <div class="meter" aria-hidden="true"><span style:width={pct(a.mix.size ? entry.count / a.mix.size : 0)}></span><i style:left={pct(entry.target)}></i></div>
        <span>{a.mix.size ? entry.count+' / '+a.mix.size+' · ' : ''}aim {pct(entry.target)}</span>
      </div>
    {/each}
    <details class="fold">
      <summary>Recent work & nearby plans</summary>
      <p>A plan can reduce overlap. Only completed work earns progression credit.</p>
      {#each a.last as session}
        <div class="history-entry">
          <span>{session.title}</span><small>{session.age===0?'Same day':session.age+'d earlier'}{session.rpe?' · RPE '+session.rpe:''}</small>
        </div>
      {/each}
      {#each a.next as name}<div class="history-entry"><span>{name}</span><small>Planned</small></div>{/each}
      {#if !a.activeSessions}
        <p>Targets come from your profile and the movement library. Logged results inform the next session.</p>
      {/if}
      {#if a.unknown.length}
        <h4>Unmatched labels</h4>
        <p>Use Profile → Exercises to confirm these. Ambiguous names only count towards shared patterns.</p>
        <p>{a.unknown.slice(0,8).map(([label,count])=>label+' ('+count+')').join(' · ')}</p>
      {/if}
    </details>
    <details class="fold">
      <summary>Programming references</summary>
      <p>The generator combines coaching methods and research. Timings, weekly aims and load limits are adjustable planning choices. The generator cannot predict your capacity.</p>
      <ul>
        <li><a href="https://www.nsca.com/education/articles/kinetic-select/introduction-to-dynamic-warm-up/" target="_blank" rel="noreferrer">NSCA on general and specific warm-ups</a></li>
        <li><a href="https://experiencelife.lifetime.life/article/fit-focused/" target="_blank" rel="noreferrer">A warm-up with light band pass-throughs</a> · <a href="https://pubmed.ncbi.nlm.nih.gov/35391860/" target="_blank" rel="noreferrer">Muscle activity during band pull-aparts</a>. The behind-the-back variation and rep counts are optional coaching choices.</li>
        <li>Denis Vasilev, <em>Kettlebell Sport · A Training Methodology Tutorial</em> and Thierry Sanchez, <em>Bogatyr Rising</em>. The generator uses the distinction between lift practice, assistance and general conditioning.</li>
        <li><a href="https://www.kbfitbritt.com/blog/all/kettlebell-sport-programming-guidelines" target="_blank" rel="noreferrer">Programming sport intervals, repeats and sustained sets</a></li>
        <li><a href="https://pubmed.ncbi.nlm.nih.gov/41843416/" target="_blank" rel="noreferrer">ACSM position on strength training</a></li>
        <li><a href="https://www.crossfit.com/essentials/crossfit-hitting-the-stimulus" target="_blank" rel="noreferrer">Scaling the intended stimulus</a> · <a href="https://pubmed.ncbi.nlm.nih.gov/40007896/" target="_blank" rel="noreferrer">EMOM and rounds for time</a></li>
        <li><a href="https://pubmed.ncbi.nlm.nih.gov/39614059/" target="_blank" rel="noreferrer">Weekly stretching dose and range of motion</a> · <a href="https://pubmed.ncbi.nlm.nih.gov/39787531/" target="_blank" rel="noreferrer">Strength work through a range of motion</a></li>
        <li><a href="https://www.nsca.com/about-us/position-statements/safe-return-to-training/" target="_blank" rel="noreferrer">Transition after a training break</a></li>
      </ul>
    </details>
  </section>
</div>

<style>
  .notes { display:grid; grid-template-columns:minmax(0,1fr); gap:1.55rem; padding-bottom:1.5rem; font-size:.88rem; line-height:1.5; overflow-wrap:anywhere; }
  section { border-top:1px solid var(--wod-line); }
  header,.history-entry { display:flex; align-items:baseline; justify-content:space-between; flex-wrap:wrap; gap:.3rem 1rem; }
  header { margin:.85rem 0 .45rem; }
  h3 { font-size:1.13rem; letter-spacing:-.025em; }
  header span,.history-note,.target,.columns { font-size:.8rem; color:var(--wod-quiet); }
  p { color:var(--color-text-secondary); margin:.35rem 0; }
  .load-entry { display:grid; align-items:start; grid-template-columns:minmax(0,1fr) auto; gap:.55rem; border-bottom:1px solid var(--color-border-soft); }
  .load-entry button { margin-top:.32rem; }
  .load-entry summary {
    display:grid; grid-template-columns:1rem 2.45rem minmax(0,1fr) minmax(6rem,auto) 7rem; gap:.25rem .4rem;
    align-items:center; min-height:2.7rem; padding:.45rem 0; list-style:none;
  }
  .load-entry summary::-webkit-details-marker { display:none; }
  .load-entry summary:hover .name { color:var(--accent-ink); }
  .load-entry summary i { color:var(--wod-quiet); }
  .load-entry details[open] i { transform:rotate(90deg); }
  summary strong { text-align:right; font-size:.96rem; }
  .target { font-weight:480; }
  .target small { display:block; font-size:.77rem; }
  .calculation { padding:0 .4rem .8rem 4.25rem; font-size:.835rem; }
  .code { font-weight:680; font-size:.8rem; }
  .entry { display:grid; grid-template-columns:minmax(10rem,1fr) minmax(0,3fr) 3.2rem; gap:.6rem; padding:.78rem 0; border-top:1px solid var(--color-border-soft); }
  .entry h4 { display:flex; gap:.66rem; align-items:baseline; font-weight:620; }
  .entry > strong { grid-column:3; grid-row:1; text-align:right; }
  .entry p { margin:0; }
  .entry p + p { margin-top:.2rem; }
  .guidance { border-left:2px solid var(--accent-ink); padding-left:.9rem; font-size:.84rem; }
  .ranges { margin:.85rem 0; }
  .range,.balance { display:grid; grid-template-columns:minmax(0,1.3fr) minmax(4rem,1fr) minmax(5rem,1fr); gap:.45rem; padding:.45rem 0; border-bottom:1px solid var(--color-border-soft); }
  .range > :not(:first-child), .balance > span { text-align:right; }
  .balance { align-items:center; grid-template-columns:minmax(0,1fr) minmax(3rem,1.5fr) minmax(6rem,1fr); }
  .balance > span { font-size:.83rem; }
  .meter { height:.36rem; background:var(--color-surface-3); position:relative; }
  .meter span { display:block; height:100%; background:var(--accent-ink); }
  .meter i { position:absolute; top:-.2rem; bottom:-.2rem; border-left:2px solid var(--color-text-primary); }
  .fold { margin-top:.8rem; font-size:.835rem; }
  .fold > summary { cursor:pointer; padding:.25rem 0; }
  .fold ul { padding-left:1rem; }
  .fold li { padding:.22rem 0; }
  .history-entry { padding:.25rem 0; }
  @media(max-width:680px){
    .load-entry summary { grid-template-columns:.75rem 1.9rem minmax(0,1fr) auto; padding:.65rem 0; }
    summary strong { font-size:.86rem; grid-row:1; grid-column:4; }
    .target { grid-column:3/-1; }
    .load-entry { gap:.15rem; }
    .calculation { padding-left:.5rem; }
    .entry { grid-template-columns:minmax(0,1fr) auto; gap:.2rem; }
    .entry > strong { grid-column:2; }
    .entry > div { grid-column:1/-1; }
    .balance { grid-template-columns:minmax(0,1fr) minmax(2rem,.6fr) minmax(5rem,1fr); }
  }
</style>
