<script lang="ts">
  import { tick } from 'svelte'
  import SessionEquipment from './SessionEquipment.svelte'
  import type { Request } from '../model'
  import type { Context } from '../prescribe'
  import { roles } from '../prescribe'
  import { acceptsFormat, acceptsPattern } from '../generate'
  import { matches } from '../profile'

  let { ctx, keepClock, onClock, onChange, onProfile, onNew }: {
    ctx: Context, keepClock: boolean, onClock: (value: boolean) => void, onChange: (patch: Partial<Request>) => Promise<void>,
    onProfile: () => void, onNew: () => void
  } = $props()
  let expanded = $state(false)
  const r = $derived(ctx.request)
  const p = $derived(ctx.rules.policy)
  const slots = $derived(ctx.rules.goals.filter(g => r.goal === 'auto' ? g.priority : g.id === r.goal).flatMap(g => g.slots))
  const patterns = $derived([...new Set(ctx.rules.movements.flatMap(m => m.patterns))].sort())
  const skipped = $derived(r.skipPatterns ?? [])
  const moves = $derived(ctx.usable.filter(m => !m.rehearses && slots.some(slot => slot.demand >= m.demand &&
    acceptsPattern(slot,m) && ctx.available.some(f => acceptsFormat(slot,f) && matches(m,slot.role,f)))).toSorted((a,b) => a.name.localeCompare(b.name)))
  const formats = $derived(ctx.available.filter(f => slots.some(slot => slot.demand >= f.demand &&
    (slot.role!=='sport' || Math.max(...f.work) <= (ctx.analysis.stage.setSeconds??Infinity)) &&
    (slot.role!=='strength' || f.min*f.work.length <= (ctx.analysis.stage.pressSets??Infinity)) &&
    (slot.role!=='conditioning' || f.min * f.stations * f.work.reduce((a,b)=>a+b,0) <= (ctx.analysis.stage.conditioningSeconds??Infinity)) &&
    acceptsFormat(slot,f) && ctx.usable.filter(m => m.demand <= slot.demand && acceptsPattern(slot,m) && matches(m, slot.role, f)).length >= f.stations)))
  const changed = async (control: HTMLSelectElement | HTMLInputElement, patch: Partial<Request>, key: keyof Request) => {
    await onChange(patch)
    await tick()
    control.value = String(ctx.request[key] ?? '')
  }
  const imported = $derived(ctx.athlete.references.filter(ref=>ref.sessions || ref.observedKg).length)
  const equipment = $derived([ctx.athlete.singles.length && ctx.athlete.singles.length + (ctx.athlete.singles.length === 1 ? ' weight' : ' weights'),
    ctx.athlete.pairs.length && ctx.athlete.pairs.length + (ctx.athlete.pairs.length === 1 ? ' pair' : ' pairs'), ...ctx.athlete.equipment].filter(Boolean).join(' · '))
</script>

<aside class={{expanded}}>
  <header class="line apart">
    <h2>Session settings</h2>
    <button class="ghost mobile" aria-expanded={expanded} onclick={() => expanded = !expanded}>
      <i class="ri-equalizer-line" aria-hidden="true"></i>{expanded ? 'Done' : r.minutes + ' min'}
    </button>
  </header>
  <div class="inputs">
    <div class="date">
      <label class="field">Training date
        <input type="date" aria-label="Training date" value={r.day} required
          onchange={e => changed(e.currentTarget,{day:e.currentTarget.value},'day')}/>
      </label>
      <label class="field">Minutes
        <input type="number" aria-label="Time limit" min={p.minMinutes} max={p.maxMinutes} required value={r.minutes}
          onchange={e => changed(e.currentTarget, {minutes:+e.currentTarget.value},'minutes')}/>
      </label>
    </div>
    <label class="field">Training goal
      <select aria-label="Training goal" value={r.goal}
        onchange={e => changed(e.currentTarget, {goal:e.currentTarget.value, focus:'',format:''},'goal')}>
        <option value="auto">Adaptive mix</option>
        {#each ctx.rules.goals as goal}<option value={goal.id}>{goal.name}</option>{/each}
      </select>
    </label>
    <div class="field">
      <span>Readiness</span>
      <div class="segment" role="group" aria-label="Readiness">
        {#each ctx.rules.readiness as item}
          <button aria-pressed={r.readiness === item.id} onclick={() => onChange({
            readiness:item.id, focus:'',format:''
          })}>{item.name}</button>
        {/each}
      </div>
    </div>
    <div class="field">
      <span>Scale this WOD</span>
      <div class="segment" role="group" aria-label="Scale this WOD">
        {#each ctx.rules.scales as scale}
          <button aria-pressed={r.scale === scale.id} onclick={() => onChange({scale:scale.id})}>{scale.name}</button>
        {/each}
      </div>
      <label class="check" title="Only scale reps, cadence and weights. Keep the same intervals and breaks.">
        <input type="checkbox" checked={keepClock} onchange={e => onClock(e.currentTarget.checked)} />Keep timer when scaling
      </label>
    </div>
    <details open={!!(r.focus || r.format || r.exclude.length || skipped.length)}>
      <summary>Movement & format</summary>
      <div class="filters">
        <label class="field">Include an exercise
          <select aria-label="Include an exercise" value={r.focus}
            onchange={e => changed(e.currentTarget,{focus:e.currentTarget.value},'focus')}>
            <option value="">Automatic</option>
            {#each moves as m}<option value={m.id}>{m.name}</option>{/each}
          </select>
        </label>
        <label class="field">Include a format
          <select aria-label="Include a format" value={r.format}
            onchange={e => changed(e.currentTarget,{format:e.currentTarget.value},'format')}>
            <option value="">Automatic</option>
            {#each Object.entries(roles) as [id,label]}
              {#if formats.some(f => f.roles[0] === id)}
                <optgroup {label}>
                  {#each formats.filter(f => f.roles[0] === id) as f}<option value={f.id}>{f.name}</option>{/each}
                </optgroup>
              {/if}
            {/each}
          </select>
        </label>
        <label class="field">Skip today
          <select aria-label="Skip today" value="" onchange={e => {
            if (e.currentTarget.value) onChange({exclude:[...r.exclude,e.currentTarget.value]})
            e.currentTarget.value = ''
          }}>
            <option value="">Choose movements…</option>
            {#each moves.filter(m => m.id !== r.focus) as m}<option value={m.id}>{m.name}</option>{/each}
          </select>
        </label>
        <label class="field">Avoid a pattern
          <select aria-label="Avoid a pattern" value="" onchange={e => {
            const id = e.currentTarget.value
            e.currentTarget.value = ''
            if (id) onChange({skipPatterns:[...skipped,id]})
          }}>
            <option value="">{skipped.length ? 'Avoid another pattern…' : 'All patterns allowed…'}</option>
            {#each patterns.filter(t => !skipped.includes(t)) as id}<option value={id}>{id.replaceAll('-', ' ')}</option>{/each}
          </select>
        </label>
        {#if r.exclude.length || skipped.length}
          <div class="line">
            {#each skipped as id}
              <button class="ghost" title="Allow this pattern again" onclick={() => onChange({skipPatterns:skipped.filter(t => t !== id)})}>
                {id.replaceAll('-', ' ')}<i aria-hidden="true" class="ri-close-line"></i>
              </button>
            {/each}
            {#each r.exclude as id}
              <button class="ghost" title="Allow again" onclick={() => onChange({exclude:r.exclude.filter(t => t !== id)})}>
                {ctx.movements.get(id)?.name}<i aria-hidden="true" class="ri-close-line"></i>
              </button>
            {/each}
          </div>
        {/if}
      </div>
    </details>
    {#if ctx.rules.coaching}
      {const guide = $derived(ctx.rules.coaching)}
      <details>
        <summary>Warm-up & mobility</summary>
        <div class="filters">
          <div class="times">
            <label class="field">Warm-up · min
              <input aria-label="Warm-up minutes today" type="number" min="6" max="30"
                value={r.warmupMinutes??''} placeholder="Auto"
                onchange={e=>changed(e.currentTarget,{warmupMinutes:e.currentTarget.value ? +e.currentTarget.value : undefined},'warmupMinutes')}/>
            </label>
            <label class="field">Mobility · min
              <input aria-label="Mobility minutes today" type="number" min="5" max="35"
                value={r.rangeMinutes??''} placeholder="Auto"
                onchange={e=>changed(e.currentTarget,{rangeMinutes:e.currentTarget.value ? +e.currentTarget.value : undefined},'rangeMinutes')}/>
            </label>
          </div>
          <label class="field">Mobility focus
            <select aria-label="Mobility focus today" value={r.mobilityArea??''}
              onchange={e=>changed(e.currentTarget,{mobilityArea:e.currentTarget.value||undefined},'mobilityArea')}>
              <option value="">Follow the lifts</option>
              {#each guide.areas as a}<option value={a.id}>{a.name}</option>{/each}
            </select>
          </label>
          <small>Leave minutes blank for automatic timing. Held positions are planned across {ctx.athlete.sessionsPerWeek??guide.sessionsPerWeek} sessions a week.</small>
        </div>
      </details>
    {/if}
    <details>
      <summary>Today’s equipment{r.rack ? ' · Custom' : ''}</summary>
      {#key r.rack}<SessionEquipment {ctx} {onChange} />{/key}
    </details>
    <label class="field">
      <span class="line apart">Movement variety <strong>{Math.round((r.exploration ?? p.exploration)*100)}</strong></span>
      <input type="range" min="0" max="100" step="5" aria-label="Movement variety"
        value={(r.exploration ?? p.exploration)*100} onchange={e => onChange({exploration:+e.currentTarget.value/100})}/>
      <small class="line apart"><span>Familiar</span><span>Explore</span></small>
    </label>
    <button class="generate" onclick={onNew}><i class="ri-shuffle-line" aria-hidden="true"></i>New variation</button>
    <div class="personal">
      <div class="line apart">
        <strong>{ctx.analysis.stage.name}</strong>
        <button class="link" onclick={onProfile}>Edit profile</button>
      </div>
      <p class="muted">{equipment || 'Bodyweight only'}</p>
      <p class="muted">{ctx.analysis.sessions} {ctx.analysis.sessions === 1 ? 'session' : 'sessions'} in History</p>
      {#if imported}<p class="muted">{imported} imported movement {imported === 1 ? 'reference' : 'references'}</p>{/if}
    </div>
  </div>
</aside>

<style>
  h2 { font-size: 1.18rem; letter-spacing: -.03em; }
  .mobile { display: none; }
  .inputs, .filters { display: grid; grid-template-columns: minmax(0,1fr); gap: 1.12rem; margin-top: 1.35rem; }
  .times { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:.65rem; }
  .date { display: grid; grid-template-columns: minmax(0,1fr) 4.65rem; gap: .65rem; }
  input[type=date] { padding-inline: .5rem; }
  .generate { color: var(--accent-ink); background: var(--wod-wash); border: 1px solid color-mix(in srgb, currentColor 32%, transparent); }
  .generate:hover { background: var(--color-accent); color: var(--color-on-accent); }
  .personal, details { padding-top: .9rem; border-top: 1px solid var(--wod-line); }
  .personal { padding-top: .6rem; }
  summary { font-size: .865rem; }
  .filters { margin-top: .9rem; gap: .75rem; }
  .inputs .segment { flex-wrap: wrap; }
  .inputs .segment button { flex-basis: 3.65rem; overflow-wrap: anywhere; }
  @media (max-width: 900px) {
    .mobile { display: inline-flex; }
    .inputs { grid-template-columns: repeat(2, minmax(0,1fr)); padding-bottom: 1rem; align-items: start; }
    aside:not(.expanded) .inputs { display: none; }
    .generate { align-self: end; }
    .personal { border: 0; padding: 0; }
  }
  @media (max-width: 570px) {
    .inputs { grid-template-columns: minmax(0, 1fr); gap: .8rem; }
    h2 { font-size: 1rem; }
  }
</style>
