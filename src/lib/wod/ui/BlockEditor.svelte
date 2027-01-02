<script lang="ts">
  import { tick } from 'svelte'
  import { clock, type Block, type Sheet, type Station } from '../model'
  import { roles, setTarget, prescribe, loadPrescription, stationCue, sidePlan, type Context } from '../prescribe'
  import { bellsFor, matches, openClock, weightLimit } from '../profile'
  import { changeFormat } from '../edit'
  import { blockVolume, secondsIn, sequenceTasks, stepReps } from '../plan'
  import { flowGroup, rehearsalFor } from '../sequences'
  import { blockPurpose, doseIssue } from '../coaching'
  import { mark, targetText, weightText } from '../explain'
  import { message } from '../client'
  import SwapDialog from './SwapDialog.svelte'

  let { ctx, sheet, block, index, onChange, onDelete, onMove, onReroll, onAlert }: {
    ctx: Context, sheet: Sheet, block: Block, index: number,
    onChange: (value: Block) => void, onDelete: () => void, onMove: (shift: number) => void,
    onReroll: () => void, onAlert: (msg: string) => void
  } = $props()
  let details = $state(false)
  let folded = $state(false)
  let hint = $state('')
  let picking = $state<number | undefined>()
  const format = $derived(ctx.formats.get(block.format)!)
  const guided = $derived(format.sequence)
  const count = $derived(sheet.blocks.length)
  const firstSide = $derived(sheet.firstSide)
  const order = $derived(firstSide === 'left' ? 'L → R' : 'R → L')
  const volume = $derived(blockVolume(block, ctx))
  const letter = $derived(String.fromCharCode(index+65))
  const compatible = $derived(ctx.available.filter(f => f.roles.includes(block.role) &&
    (!f.sequence || ctx.rules.coaching) && ctx.usable.filter(m => matches(m,block.role,f)).length >= f.stations))
  const open = $derived(openClock(format))
  const purpose = $derived(blockPurpose(ctx,sheet.blocks,block))
  const group = (s:Station) => {
    const m = ctx.movements.get(s.id)!
    const area = ctx.rules.coaching?.areas.find(a=>a.id===m.range?.area)
    return guided === 'range' && area ? area.name : flowGroup(m,block.role)
  }
  const description = $derived.by(()=>{
    if (guided) return block.stations.length + (block.stations.length === 1 ? ' drill' : ' drills') +
      (details && block.rest ? ' · Guided rest ' + block.rest + 's' : '')
    if (open) return clock(block.work[0]) + ' cap'
    const duration = block.work.length > 1 && new Set(block.work).size===1 ?
      block.work.length + ' × ' + clock(block.work[0]) : block.work.map(clock).join(' → ')
    const unit = format.style === 'clock' ? ' windows' : format.perArm ? ' per arm' : ' work'
    return duration + unit + (block.rest ? ' · ' + clock(block.rest) + ' rest' : '')
  })
  const over = $derived(doseIssue(ctx,block,sheet.blocks.slice(0,index)))
  const update = (patch: Partial<Block>) => onChange({ ...block,...patch })
  const station = (i: number, patch: Partial<Station>) => update({
    stations: block.stations.map((s, j) => i === j ? { ...s, ...patch } : s)
  })
  const number = async (input: HTMLInputElement, fallback: number, callback: (n: number) => void) => {
    if (!input.value || !input.reportValidity() || !Number.isFinite(input.valueAsNumber)) {
      input.value = String(fallback)
      return
    }
    callback(input.valueAsNumber)
  }
  const chooseFormat = async (input: HTMLSelectElement) => {
    try { onChange(changeFormat(ctx,block,ctx.formats.get(input.value)!,sheet)) }
    catch (e) { onAlert(message(e)) }
    await tick()
    input.value = block.format
  }
  const swap = (next:Block) => {
    picking = undefined
    hint = ''
    onChange(next)
  }
</script>

<section class={['block',{pinned:block.locked}]} id={'wod-'+index} aria-label={letter+' '+roles[block.role]}
  style:--paint={'var(--phase-'+block.role+')'}>
  <header>
    <div class="role">
      <span class="letter">{letter}</span>
      <h3>
        {#if guided}
          <button type="button" class="disclosure" aria-expanded={!folded}
            onclick={()=>{ folded=!folded; details=false }}>
            {guided==='warmup'?'Warm-up':'Mobility'}
            <i aria-hidden="true" class={folded?'ri-arrow-right-s-line':'ri-arrow-down-s-line'}></i>
          </button>
        {:else}{roles[block.role]}{/if}
      </h3>
    </div>
    <div class="timing">
      {#if !guided && format.style !== 'amrap'}
        <label title={open ? 'Rounds to finish' : 'Cycles through all stations'}>
          <input type="number" aria-label={letter+' rounds'} min="1" max="40" value={block.cycles}
            onchange={e => number(e.currentTarget,block.cycles,n => update({cycles:n}))} />
          <span>{open ? 'rds' : '×'}</span>
        </label>
      {/if}
      {#if !guided || details}
        <select aria-label={letter+' format'} value={block.format} onchange={e => chooseFormat(e.currentTarget)}>
          {#if !compatible.some(f => f.id === format.id)}<option value={format.id}>{format.name}</option>{/if}
          {#each compatible as f}<option value={f.id}>{f.name}</option>{/each}
        </select>
      {:else}
        <span class="guided-time">{description}</span>
      {/if}
    </div>
    <div class="commands">
      <strong>{clock(secondsIn(block,ctx))}</strong>
      <button class={['icon',{on:block.locked}]} aria-label={'Lock block '+letter} aria-pressed={block.locked}
        title={block.locked ? 'Unlock block' : 'Keep when rebuilding or scaling'} onclick={()=>update({locked:!block.locked})}>
        <i class={block.locked ? 'ri-lock-line' : 'ri-lock-unlock-line'} aria-hidden="true"></i>
      </button>
      <button class="icon" aria-label={'Regenerate block '+letter} title="Regenerate this block" disabled={block.locked}
        onclick={onReroll}><i class="ri-refresh-line" aria-hidden="true"></i></button>
      <button class={['icon',{on:details}]} aria-label={'Edit block '+letter} title="Timing, cues and block controls"
        aria-expanded={details} onclick={()=>{folded=false; details=!details}}><i class="ri-equalizer-line" aria-hidden="true"></i></button>
    </div>
  </header>
  {#if !guided || details}
    <div class="summary">
      <span>{description}</span>
      {#if volume}
        <span>{volume.total} {volume.perRound ? 'reps / round' : 'total reps'}{volume.perSide ? ' · '+volume.perSide+' / side' : ''}</span>
      {/if}
      {#if block.locked}<span>Locked</span>{/if}
    </div>
  {/if}
  {#if !folded && (block.role==='conditioning' || block.role==='strength' || block.role==='sport')}
    <p class="method">{format.instruction}</p>
  {/if}
  {#if block.role==='prep' && ctx.rules.coaching && sheet.blocks.some(b=>['sport','strength','conditioning'].includes(b.role)) && secondsIn(block,ctx)<ctx.rules.coaching.shortWarmupMinutes*60}
    <p class="alert-note">Shorter than your usual preparation. Check the positions and take extra warm-up sets if needed.</p>
  {/if}
  {#if over}
    <p class="alert-note">{over}</p>
  {/if}
  {#if folded && guided}
    <p class="folded">{[...new Set(block.stations.map(group))].join(' → ')}</p>
  {:else}
  <div class={['exercises',{guided:!!guided}]}>
    {#each block.stations as s,i}
      {const m = $derived(ctx.movements.get(s.id)!)}
      {const side = $derived(sidePlan(m,format,s))}
      {const loads = $derived(bellsFor(ctx.athlete,m).filter(v=>v<=weightLimit(ctx.athlete,m)))}
      {const invalidLoad = $derived(!!s.kg && !loads.includes(s.kg))}
      {const offList = $derived(!ctx.usable.some(move=>move.id===m.id))}
      {const label = $derived(mark(index,i))}
      {const start = $derived(guided && (!i || group(s)!==group(block.stations[i-1])))}
      {const trial = $derived(m.rehearses && rehearsalFor(ctx,m,sheet.blocks))}
      {const estimate = $derived(m.bells && !guided ? loadPrescription(ctx,m,format) : undefined)}
      <div class={['row',{start,withLoad:!!m.bells}]}>
        {#if guided}
          <div class={['step',{empty:!start}]}>{#if start}{group(s)}{/if}</div>
        {/if}
        <div class="choice">
          <button type="button" class="name" title={'Replace '+m.name} aria-haspopup="dialog"
            aria-label={'Swap '+label+' · '+m.name} data-movement={m.id} onclick={()=>picking=i}>
            <span>{m.name}</span><i class="ri-arrow-left-right-line" aria-hidden="true"></i>
          </button>
          <button class="hint" type="button" title={stationCue(m,s)} aria-label={'Technique cue for '+m.name}
            aria-expanded={details || hint===m.id} onclick={()=>hint=hint===m.id ? '' : m.id}>
            <i class="ri-information-line" aria-hidden="true"></i>
          </button>
          {#if !guided}
            <span class="meta">
              {#if side==='alternate'}{order} · separate sets{:else if side==='switch'}{order} · halfway{/if}
              {#if m.counter!=='disabled' && !open}{side!=='both' ? ' · ' : ''}{m.counter} counter{/if}
            </span>
          {:else if m.range?.mode}
            <span class="meta">{m.range.mode==='hold' ? 'Hold' : 'Active control'}</span>
          {/if}
        </div>
        <div class="target">
          {#if guided && s.seconds}
            {#if details}
              <div class="step-edit">
                <label><input aria-label={label+' passes'} type="number" min="1" max="12" value={s.passes??1}
                  onchange={e=>number(e.currentTarget,s.passes??1,n=>station(i,{passes:n>1?n:undefined}))}/>×</label>
                <label><input aria-label={label+' seconds per interval'} type="number" min="5" max="1800" value={s.seconds}
                  onchange={e=>number(e.currentTarget,s.seconds!,n=>station(i,{seconds:n}))}/>s</label>
              </div>
            {/if}
            <span>{targetText(ctx,block,s)}</span>
            {#if side==='alternate'}<small>Each side</small>
            {:else if side==='switch' && !s.reps}<small>Equal time per side</small>{/if}
          {/if}
          {#if s.rpm}
            <label>
              <input aria-label={label+' rpm'} type="number" min="1" max="100" step="any" value={s.rpm}
                onchange={e => number(e.currentTarget,s.rpm!,n => station(i,{rpm:n}))} />rpm
            </label>
            {const repTargets = $derived(block.work.map(t=>setTarget(s,m,t,format)!))}
            {const effective = $derived([...new Set(repTargets.map((v,idx)=>+(v*60/block.work[idx]).toFixed(2)))])}
            <small>{targetText(ctx,block,s)}</small>
            {#if effective.length !== 1 || effective[0] !== s.rpm}
              <small title="Rounded to whole repetitions and balanced sides">Timer {effective.join(' / ')} rpm</small>
            {/if}
          {:else if s.reps}
            {#if !guided || details}
              <label>
                <input aria-label={label+' reps'} type="number" min={side==='switch'?2:1}
                  max="200" step={side==='switch'?2:1} value={s.reps}
                  onchange={e=>number(e.currentTarget,s.reps!,n=>station(i,{reps:n}))} />
                {block.repWave ? 'peak' : m.complex ? (s.reps===1?'pass':'passes') : side==='alternate'?'/ side':'reps'}
              </label>
            {/if}
            {#if block.repWave}
              <small>{block.repWave.map((_,j)=>stepReps(block,s,m,j)).join(' → ')}{side==='alternate'?' / side':side==='switch'?' total':''}</small>
            {:else if side==='switch'}<small>{s.reps/2} {s.reps===2?'rep':'reps'} / side</small>
            {:else if guided}<small>{s.reps} {s.reps===1?'rep':'reps'}</small>{/if}
          {:else if !guided}
            <span>{targetText(ctx,block,s)}</span>
            {#if side==='switch'}<small>Change sides halfway</small>{/if}
          {/if}
        </div>
        <div class="load">
          {#if m.bells}
            <select id={'load-'+label} aria-label={label+' kg per bell'} value={s.kg??''}
              title={'Select weight per bell · '+weightText(m,s)} onchange={e=>station(i,{kg:+e.currentTarget.value||undefined})}>
              <option value="">{weightText(m,{})}</option>
              {#if invalidLoad}<option value={s.kg}>{weightText(m,s)}</option>{/if}
              {#each loads as kg}<option value={kg}>{weightText(m,{kg})}</option>{/each}
            </select>
          {:else if !guided}
            <span>{m.equipment.join(' · ') || 'Bodyweight'}</span>
          {:else if side!=='both'}
            <span>{order}</span>
          {/if}
        </div>
        {#if invalidLoad || offList}
          <span class="alert-note info">Outside today’s equipment or profile. Choose a replacement.</span>
        {:else if estimate?.ref.kg && !s.kg && !estimate.kg}
          <span class="alert-note info">No available weight fits today’s limit. Use a lighter bell or swap the exercise. See Why this session.</span>
        {:else if estimate?.progressionCap && s.kg && s.kg>estimate.progressionCap}
          <span class="alert-note info">Above your current progression for this lift. Check the weight before starting.</span>
        {:else if trial && !trial.linked}
          <span class="alert-note info">This trial no longer matches a working lift. Regenerate the warm-up.</span>
        {:else if trial && s.kg && (!trial.kg || s.kg>trial.kg)}
          <span class="alert-note info">Review this trial. It is above the suggested warm-up load.</span>
        {/if}
        {#if m.complex}
          <div class="info">{sequenceTasks(s,m,firstSide,ctx).map(t=>t.plannedReps+' × '+t.label).join(' → ')}</div>
        {/if}
        {#if details || hint===m.id}
          <div class="info cue">
            <span>{stationCue(m,s)}</span>
            {#if guided && side==='alternate'}<span class="muted">{order} · one hold per side</span>{/if}
            {#if guided && side==='switch'}<span class="muted">{order} · guided switch at {clock(s.seconds!/2)}</span>{/if}
          </div>
        {/if}
      </div>
    {/each}
  </div>
  {/if}
  {#if details}
    <div class="options">
      <p>{purpose}</p>
      {#if block.repWave}
        <label class="field">Relative step sizes · highest step uses peak reps
          <input class="steps" aria-label={letter + ' rep steps'} value={block.repWave.join(' / ')}
            onchange={e=>{
              const control = e.currentTarget
              const steps = control.value.trim().split(/[ ,/]+/).map(Number)
              if (steps.length !== block.work.length || new Set(steps).size < 2 ||
                !steps.every(v=>Number.isInteger(v) && v >= 1 && v <= 100)) {
                onAlert('Choose ' + block.work.length + ' step sizes from 1 to 100. At least one step should differ.')
                control.value = block.repWave!.join(' / ')
              } else update({repWave:steps})
            }} />
        </label>
      {/if}
      <div class="line">
        {#each (guided ? [] : block.work) as seconds, idx}
          <label class="field">{open ? 'Cap' : 'Work'}{block.work.length > 1 ? ' ' + (idx+1) : ''} (s)
            <input type="number" min="5" max="1800" value={seconds}
              onchange={e => number(e.currentTarget,seconds,n => update({work:block.work.map((original, j) => j === idx ? n : original)}))} />
          </label>
        {/each}
        {#if guided || !open && format.style !== 'clock' && format.style !== 'flow'}
          <label class="field">{guided ? 'Between steps (s)' : 'Rest (s)'}
            <input type="number" min="0" max="900" value={block.rest}
              onchange={e => number(e.currentTarget,block.rest,n => update({rest:n}))}/>
          </label>
        {/if}
        {#if index < count-1}
          <label class="field">To next (s)
            <input type="number" min="0" max="600" value={block.transition}
              onchange={e => number(e.currentTarget,block.transition,n => update({transition:n}))}/>
          </label>
        {/if}
      </div>
      <div class="line apart">
        <div class="line">
          <button class="ghost" disabled={index === 0} onclick={() => onMove(-1)}>Move up</button>
          <button class="ghost" disabled={index === count-1} onclick={() => onMove(1)}>Move down</button>
          {#if !guided}<button disabled={block.locked} onclick={() => update({
            stations: block.stations.map(s => prescribe(ctx, ctx.movements.get(s.id)!, format))
          })}>Reset targets</button>{/if}
        </div>
        <button class="remove" disabled={count < 2 || block.locked} onclick={onDelete}>Remove block</button>
      </div>
    </div>
  {/if}

  {#if block.transition && index < count-1}
    <div class="next"><span><i class="ri-time-line" aria-hidden="true"></i> {clock(block.transition)} to next block</span></div>
  {/if}
</section>
{#if picking!==undefined && block.stations[picking]}
  <SwapDialog {ctx} {sheet} {block} index={picking} label={mark(index,picking)} onSelect={swap} onClose={()=>picking=undefined}/>
{/if}


<style>
  .block {
    --indent:2.4rem; container-type:inline-size; min-width:0; scroll-margin-top:5rem;
    padding:.75rem 0 .45rem; border-top:1px solid var(--wod-line);
  }
  :global(.block:has(.next)) + .block { border-top:0; padding-top:.35rem; }
  .block.pinned header { background:var(--wod-wash); }
  header,.row { display:grid; align-items:center; gap:.3rem .6rem; }
  header { grid-template-columns:minmax(0,1.05fr) minmax(0,1fr) auto; }
  .role,.timing,.commands,.summary,.choice,.timing label,.target label,.step-edit { display:flex; align-items:center; min-width:0; }
  .role { gap:.6rem; }
  .disclosure { min-height:2rem; font:inherit; letter-spacing:inherit; text-align:left; padding:0 .2rem 0 0; gap:.3rem; }
  .disclosure i { color:var(--wod-quiet); }
  .folded { font-size:.8rem; color:var(--color-text-secondary); padding:.3rem 0 .45rem var(--indent); }
  h3 { font-size:1.13rem; letter-spacing:-.025em; font-weight:690; line-height:1.16; }
  .letter {
    width:1.8rem; height:1.8rem; display:grid; place-items:center; font-family:var(--font-display);
    color:var(--color-text-primary); background:color-mix(in srgb,var(--paint) 14%,transparent);
    border-left:3px solid var(--paint); font-weight:670; font-size:.91rem; flex-shrink:0;
  }
  .timing { gap:.55rem; font-size:.83rem; justify-content:flex-end; color:var(--wod-quiet); }
  .timing label,.target label,.step-edit { gap:.36rem; }
  .timing label { flex-shrink:0; }
  .timing select { border-color:transparent; background:transparent; max-width:15rem; min-height:2.15rem; }
  .timing select:hover { background:var(--wod-paper); border-color:var(--wod-line); }
  .timing select option { background:var(--wod-paper); }
  .commands { justify-content:flex-end; }
  .commands strong { font:660 1.08rem var(--font-display); letter-spacing:-.035em; min-width:3.3rem; text-align:right; margin-right:.6rem; }
  .summary { flex-wrap:wrap; gap:.3rem .75rem; color:var(--wod-quiet); font-size:.82rem; padding:.12rem 0 .24rem var(--indent); }
  .method { color:var(--color-text-secondary); font-size:.84rem; padding:.1rem 0 .25rem var(--indent); }
  .summary span + span { padding-left:.75rem; border-left:1px solid var(--wod-line); }
  .exercises { margin:.25rem 0 0 var(--indent); }
  .row { grid-template-columns:minmax(0,1fr) 11rem 8.4rem; min-height:3.8rem; padding:.35rem .15rem .35rem 0; }
  .row + .row { border-top:1px solid var(--color-border-soft); }
  .guided .row { grid-template-columns:9.5rem minmax(0,1fr) 11rem 8.4rem; min-height:2rem; padding:.13rem .15rem .13rem 0; }
  .guided .row:not(.start) { border-top:0; }
  .guided .row.start:not(:first-child) { padding-top:.32rem; margin-top:.12rem; }
  .step { font-size:.78rem; color:var(--color-text-secondary); font-weight:590; line-height:1.32; }
  .choice { flex-wrap:wrap; gap:.05rem; }
  .name {
    text-align:left; color:var(--color-text-primary); padding:.3rem .28rem; margin-left:-.28rem;
    min-height:1.9rem; font-size:.95rem; line-height:1.22; font-weight:640; gap:.56rem;
    overflow-wrap:anywhere; max-width:100%;
  }
  .name i { font-size:.92rem; color:var(--wod-quiet); }
  .name:hover,.name:hover i { color:var(--accent-ink); }
  .hint { padding:.28rem; min-height:1.88rem; min-width:1.88rem; color:var(--wod-quiet); }
  .hint i { font-size:.97rem; }
  .hint[aria-expanded=true] { color:var(--accent-ink); }
  .meta { font-size:.77rem; color:var(--wod-quiet); }
  .meta:empty { display:none; }
  .choice .meta:not(:empty) { flex-basis:100%; }
  .guided .choice .meta:not(:empty) { flex-basis:auto; margin-left:.45rem; }
  .guided .name { font-weight:550; font-size:.885rem; }
  .target,.load { font-size:.845rem; display:grid; align-items:center; gap:.12rem; color:var(--color-text-secondary); }
  .target span { color:var(--color-text-primary); font-weight:570; }
  .target small { font-size:.77rem; line-height:1.35; }
  .timing input,.target input,.load select {
    min-height:2.05rem; padding:.3rem .5rem; border-radius:var(--radius-control); font-weight:560;
  }
  .timing input { width:3.4rem; }
  .target input { width:4.7rem; }
  .step-edit label:first-child input { width:3.4rem; }
  .step-edit label:nth-child(2) input { width:4.3rem; }
  .load span { text-align:right; font-size:.8rem; color:var(--wod-quiet); }
  .info { grid-column:1/-1; font-size:.825rem; line-height:1.44; }
  .cue { display:grid; gap:.15rem; color:var(--color-text-secondary); padding:.2rem 0 .5rem .85rem; border-left:2px solid var(--paint); }
  .guided .info { grid-column:2/-1; }
  .options { display:grid; gap:.7rem; padding:.85rem 0 .6rem var(--indent); border-top:1px solid var(--wod-line); margin-top:.45rem; }
  .options p { font-size:.85rem; color:var(--color-text-secondary); }
  .options input { width:6rem; }
  .options .steps { width:min(100%,20rem); }
  .remove { color:var(--wod-error); }
  .next { display:flex; align-items:center; gap:.8rem; margin-top:.45rem; font-size:.75rem; color:var(--wod-quiet); }
  .next::before,.next::after { content:''; flex:1; height:1px; border-top:1px dashed var(--wod-line); }
  .next::before { flex:0 0 1.6rem; }
  .next span { display:flex; align-items:center; gap:.38rem; }
  .next i { font-size:.92rem; }
  @container(max-width:780px){
    .guided .row { grid-template-columns:7.25rem minmax(0,1fr) 9.7rem 7.5rem; }
    .row { grid-template-columns:minmax(0,1fr) 9.7rem 7.5rem; }
    .guided .choice .meta:not(:empty) { margin-left:0; }
    .step-edit { flex-wrap:wrap; }
    .name { font-size:.91rem; }
    header { grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto; }
  }
  @container(max-width:660px){
    header { grid-template-columns:minmax(0,1fr) auto; gap:.4rem; }
    .timing { grid-row:2; grid-column:1/-1; justify-content:start; }
    .commands strong { min-width:0; margin-right:.2rem; }
    .method { padding-left:0; }
    .summary { padding:0; margin:.2rem 0; }
    .exercises { margin-left:0; }
    .row,.guided .row { grid-template-columns:minmax(0,1fr) auto; gap:.25rem .4rem; padding:.48rem 0; }
    .guided .row:not(.withLoad) { padding:.1rem 0; }
    .choice { grid-column:1; }
    .step { grid-column:1/-1; font-size:.78rem; padding-top:.28rem; }
    .step.empty { display:none; }
    .target { grid-column:1; }
    .guided .row:not(.withLoad) .target { grid-column:2; justify-items:end; }
    .load { grid-column:2; width:auto; }
    .load:has(select) { width:8.4rem; }
    .guided .load:has(span),.guided .load:empty { display:none; }
    .choice:has(.meta) { gap:.12rem; }
    .withLoad .choice,.row:not(.withLoad):not(.guided .row) .choice { grid-column:1/-1; }
    .guided .info,.info { grid-column:1/-1; }
    .options { padding-left:0; }
    .timing select { padding-left:.15rem; }
  }
  @container(max-width:370px){
    .commands button { min-width:2rem; padding:.3rem; }
    h3 { font-size:1rem; }
    .role { gap:.4rem; }
    .letter { width:1.45rem; height:1.5rem; }
    .commands strong { font-size:.96rem; }
    .step-edit { flex-direction:column; align-items:end; }
    .target { font-size:.805rem; }
    .guided .row:has(.step-edit) .target,.guided .row:has(.step-edit) .choice { grid-column:1/-1; }
  }
  @media(max-width:760px),(pointer:coarse){
    .name,.hint { min-height:2.4rem; }
    .timing input,.load select,.target input { min-height:2.45rem; }
  }
</style>
