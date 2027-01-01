<script lang="ts">
  import { untrack } from 'svelte'
  import { modal } from '$lib/actions/modal'
  import { type Movement, type Role, type Rules, validate, movementSchema } from '../model'
  import { roles } from '../prescribe'
  import { message } from '../client'

  let { existing, movements, coaching, onSave, onClose }: {
    coaching: Rules['coaching']
    existing?: Movement, movements: Movement[], onSave: (value: Movement) => void, onClose: () => void
  } = $props()
  const original = untrack(() => existing)
  let name = $state(original?.name ?? '')
  let cue = $state(original?.cue ?? '')
  let selected = $state<Role[]>([...(original?.roles ?? ['support'])])
  let patterns = $state(original?.patterns.join(', ') ?? '')
  let equipment = $state(original?.equipment.join(', ') ?? '')
  let aliases = $state(original?.aliases.join(', ') ?? '')
  let bells = $state(original?.bells ?? 1)
  let side: Movement['side'] = $state(original?.side ?? 'both')
  let loadFrom = $state(original?.loadFrom ?? '')
  const linked = $derived(movements.filter(m => !m.complex && m.id !== original?.id && m.bells === bells &&
    m.patterns.some(pattern => keys(patterns).includes(pattern))))
  let specificity = $state(original?.specificity ?? 0.5)
  let demand = $state(original?.demand ?? 1)
  let reps = $state<number | undefined>(original?.reps)
  let rpm = $state<number | undefined>(original?.rpm)
  let counter: Movement['counter'] = $state(original?.counter ?? 'disabled')
  let family = $state(original?.family ?? '')
  let floor = $state(!!original?.floor)
  let area = $state(original?.range?.area ?? '')
  let mode = $state(original?.range?.mode ?? 'hold')
  let sideCue = $state(original?.range?.sideCue ?? '')
  let prepare = $state(original?.prepare ?? '')
  let rehearses = $state([...(original?.rehearses ?? [])])
  let approach = $state(!!original?.approach)
  const targets = $derived(movements.filter(m=>m.id!==original?.id &&
    m.roles.some(r=>['sport','strength','conditioning','support'].includes(r)) && (!bells || m.bells===bells)))
  let error = $state('')
  const keys = (value: string) => value.toLowerCase().trim().split(/[,\s]+/).filter(Boolean)

  function submit(e: SubmitEvent) {
    e.preventDefault()
    try {
      const slug = name.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
      if (selected.includes('mobility') && area && (bells || reps || rpm || counter!=='disabled')) {
        throw new Error('For timed holds and active control, choose no bells, clear rep and pace targets and turn the counter off.')
      }
      const rehearsal = selected.includes('prep') && prepare==='practise'
      if (rehearsal && !rehearses.length) throw new Error('Select the lift this trial prepares.')
      if (rehearsal && bells && rehearses.some(id=>!targets.some(t=>t.id===id))) {
        throw new Error('Each lift needs the same bell count as its loaded trial.')
      }
      onSave(validate(movementSchema, {
        ...(original?.complex ? { complex:original.complex } : {}),
        ...(family ? {family} : {}),
        ...(floor ? {floor:true} : {}),
        ...(selected.includes('prep') && prepare ? {prepare} : {}),
        ...(rehearsal ? {rehearses,...(approach?{approach:true}:{})} : {}),
        ...(selected.includes('mobility') && area ? {range:{area,mode,...(side==='switch' && mode==='hold' && sideCue.trim()?{sideCue:sideCue.trim()}:{})}} : {}),
        name, id: original?.id || ('custom-' + (slug || crypto.randomUUID())).slice(0,48),
        ...(bells && !original?.complex && linked.some(m=>m.id === loadFrom) ? { loadFrom } : {}),
        ...(selected.includes('sport') ? { specificity } : {}),
        cue, roles: selected, patterns: keys(patterns), equipment: keys(equipment),
        aliases: aliases.split(',').map(a => a.trim()).filter(Boolean), bells, demand,
        side: bells === 2 ? 'both' : side, reps: reps || undefined,
        rpm: rpm || undefined, counter, ambiguous: original?.ambiguous ?? bells === 2
      }))
    } catch (e) { error = message(e) }
  }
</script>

<div class="shade"></div>
<div role="dialog" aria-modal="true" aria-label="Movement details" {@attach modal(() => ({ onClose }))}>
  <form onsubmit={submit}>
    <header class="line apart">
      <h2>{existing ? 'Edit movement' : 'New movement'}</h2>
      <button type="button" class="icon" aria-label="Close movement editor" onclick={onClose}><i class="ri-close-line" aria-hidden="true"></i></button>
    </header>
    <div class="fields">
      <label class="field wide">Exercise name<input required maxlength="70" bind:value={name} /></label>
      {#if original?.complex}
        <div class="wide muted">
          {original.complex.map(s => s.reps + ' × ' + s.id + (s.side ? ' (' + s.side + ')' : '')).join(' → ')}
          <p>To edit steps or change their order, use the complex field in Rules.</p>
        </div>
      {/if}
      <fieldset class="wide">
        <legend>Use in</legend>
        {#each Object.entries(roles) as [key,label]}
          <label class="check"><input type="checkbox" value={key} bind:group={selected} />{label}</label>
        {/each}
      </fieldset>
      {#if selected.includes('sport')}
        <label class="field wide">Relevance to sport sets · {Math.round(specificity*100)}%
          <input type="range" min="0" max="1" step="0.05" bind:value={specificity}/>
          <small class="line apart"><span>Assistance drill</span><span>Competition lift</span></small>
        </label>
      {/if}
      <label class="field wide">Movement patterns
        <input bind:value={patterns} required placeholder="e.g. hinge, grip, trunk" />
        <small>Use short tags for related movements. Separate tags with commas.</small>
      </label>
      <label class="field">Kettlebells
        <select bind:value={bells}>
          <option value={0}>None</option><option value={1}>Single</option><option value={2}>Pair</option>
        </select>
      </label>
      <label class="field">Other gear
        <input placeholder="e.g. band" bind:value={equipment} />
      </label>
      {#if coaching}
        {#if selected.some(role=>['sport','strength','conditioning'].includes(role))}
          <label class="field wide">Movement family
            <select bind:value={family}>
              <option value="">Use the movement patterns</option>
              {#if family && !coaching.skills.some(s=>s.id===family)}<option value={family}>{family}</option>{/if}
              {#each coaching.skills as skill}<option value={skill.id}>{skill.name}</option>{/each}
            </select>
            <small>A family connects your movement to warm-up drills, technical cues and assistance.</small>
          </label>
        {/if}
        {#if selected.includes('prep')}
          <label class="field">Warm-up step
            <select bind:value={prepare}>
              <option value="">General movement</option>
              <option value="pulse">Raise heart rate</option>
              <option value="move">Move through range</option>
              <option value="prime">Practise the pattern</option>
              <option value="practise">Rehearse a lift</option>
            </select>
          </label>
          <label class="check"><input type="checkbox" bind:checked={floor}/>On the floor</label>
          {#if prepare==='practise'}
            <div class="wide">
              <label class="field">Lifts to rehearse
                <select value="" onchange={e=>{
                  if (e.currentTarget.value) rehearses.push(e.currentTarget.value)
                  e.currentTarget.value=''
                }}>
                  <option value="">Add a lift…</option>
                  {#each targets.filter(m=>!rehearses.includes(m.id)) as m}<option value={m.id}>{m.name}</option>{/each}
                </select>
              </label>
              <div class="line targets">
                {#each rehearses as id}
                  <button type="button" class="ghost" title="Remove lift" onclick={()=>rehearses=rehearses.filter(x=>x!==id)}>
                    {movements.find(m=>m.id===id)?.name ?? id} <i aria-hidden="true" class="ri-close-line"></i>
                  </button>
                {/each}
              </div>
              <label class="check"><input type="checkbox" bind:checked={approach}/>Short final trial after a lighter set</label>
            </div>
          {/if}
        {/if}
        {#if selected.includes('mobility')}
          <label class="field">Mobility area
            <select bind:value={area}>
              <option value="">General mobility</option>
              {#each coaching.areas as a}<option value={a.id}>{a.name}</option>{/each}
            </select>
          </label>
          {#if area}
            <label class="field">Mobility method
              <select bind:value={mode}>
                <option value="hold">Static hold</option>
                <option value="control">Active control</option>
              </select>
            </label>
            {#if side==='switch' && mode==='hold'}
              <label class="field wide">Cue for separate timed sides
                <input type="text" maxlength="200" bind:value={sideCue} placeholder="Optional" />
                <small>Adding a cue gives each side its own timer in new holds. Use <code>{'{side}'}</code> for left or right. Shared single intervals keep the original cue.</small>
              </label>
            {/if}
            <small class="wide">Timed and unloaded. Only confirmed static holds add to the weekly total.</small>
          {/if}
        {/if}
      {/if}
      {#if bells && !original?.complex && linked.length}
        <label class="field wide">Related lift for optional weight estimates
          <select bind:value={loadFrom}>
            <option value="">None</option>
            {#each linked as m}<option value={m.id}>{m.name}</option>{/each}
          </select>
          <small>Choose a close variation. Enable suggestions in Equipment to use this link.</small>
        </label>
      {/if}
      <label class="field">Sides
        <select bind:value={side} disabled={bells === 2}>
          <option value="both">Together</option>
          <option value="alternate">One set per side</option>
          <option value="switch">{reps ? 'Equal reps each side' : sideCue && mode==='hold' && area ? 'Separate holds or halfway change' : 'Change sides halfway'}</option>
        </select>
      </label>
      <label class="field">Skill demand
        <select bind:value={demand}>
          <option value={1}>Low</option><option value={2}>Moderate</option><option value={3}>High</option>
        </select>
      </label>
      <label class="field">Reps per set<input type="number" min="1" max="200" placeholder="Time only" bind:value={reps}/></label>
      <label class="field">Sport pace (rpm)<input type="number" min="1" max="100" step="any" placeholder="Optional" bind:value={rpm}/></label>
      <label class="field">Rep counter
        <select bind:value={counter}>
          <option value="disabled">Off</option><option value="lockout">Lockout</option><option value="swing">Swing</option>
        </select>
      </label>
      <label class="field">Older names in History<input bind:value={aliases} placeholder="Comma-separated" /></label>
      <label class="field wide">Coaching cue<textarea required maxlength="200" rows="2" bind:value={cue}></textarea></label>
    </div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <footer class="line apart">
      <button type="button" class="ghost" onclick={onClose}>Cancel</button>
      <button class="primary" type="submit">{existing ? 'Update movement' : 'Add movement'}</button>
    </footer>
  </form>
</div>

<style>
  .shade { position: fixed; inset: 0; z-index: 90; background: rgb(0 0 0 / 55%); }
  [role=dialog] {
    position: fixed; inset: 50% auto auto 50%; transform: translate(-50%, -50%); z-index: 91;
    width: min(39rem, calc(100vw - 1rem)); padding: clamp(.9rem, 3vw, 1.5rem); background: var(--wod-paper);
    border-radius: var(--radius-card); border: 1px solid var(--wod-line);
  }
  form { display: flex; flex-direction: column; gap: 1rem; max-height: 85dvh; }
  .fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .75rem; overflow: auto; padding: 4px; }
  .wide { grid-column: 1 / -1; }
  fieldset { margin: 0; padding: 0; border: 0; min-width:0; }
  .targets { margin:.3rem 0; }
  .targets button { font-size:.8rem; }
  .check { font-size: .83rem; margin-right: .9rem; }
  @media(max-width:480px) { .fields { grid-template-columns:minmax(0,1fr); } }
</style>
