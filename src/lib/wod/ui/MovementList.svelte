<script lang="ts">
  import type { Athlete, Movement, Reference, Rules } from '../model'
  import { historicalLoads, type Analysis } from '../history'
  import { checkRules } from '../profile'
  import { roles } from '../prescribe'
  import { clone } from '../edit'
  import MovementForm from './MovementForm.svelte'

  let { draft = $bindable(), rules, history }: { draft: Athlete, rules: Rules, history: Analysis } = $props()
  let search = $state('')
  let filter = $state('')
  let editing: Movement | null | undefined = $state.raw(undefined)
  let changed = $state('')
  let shown = $derived(rules.movements.filter(m => {
    const match = [m.name, ...m.patterns, ...m.aliases].join(' ').toLowerCase().includes(search.trim().toLowerCase())
    if (!match) return false
    if (!filter) return true
    if (filter === 'new') return !history.evidence.get(m.id)?.sessions && !reference(m.id)?.sessions
    if (filter === 'prefer') return draft.preferred.includes(m.id)
    if (filter === 'avoid') return draft.excluded.includes(m.id)
    return m.roles.some(role => role === filter)
  }))

  function reference(id: string) { return draft.references.find(r => r.id === id) }
  function setRef(id: string, field: keyof Pick<Reference,'kg'|'limit'|'reps'|'rpm'>, text: string) {
    const next = { ...reference(id), id, [field]: text === '' ? undefined : Number(text) }
    draft.references = draft.references.filter(r => r.id !== id).concat(next)
  }
  function clearSnapshot() {
    draft.references = draft.references.flatMap(({ observedKg, sessions, ...ref }) =>
      Object.keys(ref).some(k => k !== 'id' && ref[k as keyof typeof ref] != null) ? [ref] : [])
  }
  function prefer(id: string, value: string) {
    draft.preferred = draft.preferred.filter(m => m !== id)
    draft.excluded = draft.excluded.filter(m => m !== id)
    if (value === 'prefer') draft.preferred.push(id)
    if (value === 'avoid') draft.excluded.push(id)
  }
  function save(m: Movement) {
    if (!editing && rules.movements.some(x => x.id === m.id)) throw new Error('Use a different name for the new exercise.')
    const next = clone(rules)
    if (editing) next.movements = next.movements.map(x => x.id === m.id ? m : x)
    else next.movements.unshift(m)
    draft.rules = checkRules(next)
    filter = ''
    search = m.name
    changed = m.name + ' added to this draft. Check equipment, then save the profile.'
    editing = undefined
  }
</script>

<div class="line apart">
  <h2>Exercises</h2>
  <button type="button" class="ghost" onclick={() => editing = null}><i class="ri-add-line" aria-hidden="true"></i>New movement</button>
</div>
<p class="muted">Set comfortable working numbers per bell. Empty fields use matched history when available. Choose Avoid to remove a movement from generation and swaps.</p>
{#if draft.references.some(ref => ref.sessions || ref.observedKg)}
  <div class="line apart">
    <span class="muted">Imported references fill gaps in local History. Manual values take priority.</span>
    <button class="link" type="button" onclick={clearSnapshot}>Remove imported estimates</button>
  </div>
{/if}
<div class="query">
  <input type="search" aria-label="Search exercises" placeholder="Search lifts, patterns or aliases" bind:value={search}/>
  <select aria-label="Filter exercises" bind:value={filter}>
    <option value="">All movements</option>
    <option value="new">Unfamiliar</option><option value="prefer">Preferred</option><option value="avoid">Excluded</option>
    {#each Object.entries(roles) as [id, label]}<option value={id}>{label}</option>{/each}
  </select>
</div>
{#if changed}<p class="muted" role="status">{changed}</p>{/if}
<div class="table">
  <div class="row heading tagline"><span>{shown.length} movements</span><span>Choice</span><span>Kg</span><span>Limit</span><span>Reps</span><span>RPM</span></div>
  {#each shown as m (m.id)}
    {const ref = $derived(reference(m.id))}
    {const info = $derived(history.evidence.get(m.id))}
    {const loads = $derived(info && historicalLoads(info,ref,rules.policy.minLoadSessions))}
    {const count = $derived(Math.max(ref?.sessions ?? 0, info?.sessions ?? 0))}
    <div class={["row", {blocked: draft.excluded.includes(m.id)}]}>
      <button type="button" class="edit" aria-label={'Edit ' + m.name} onclick={() => editing = m}>
        <strong>{m.name}<i class="ri-pencil-line" aria-hidden="true"></i></strong>
        <small>{[m.bells ? m.bells + ' KB' : null,...m.equipment, count ? count + (count === 1 ? ' session' : ' sessions') : 'New'].filter(Boolean).join(' · ')}</small>
        {#if m.bells && info?.skipped.size}
          <small title={[...info.skipped].map(([reason,n])=>reason+' ('+n+')').join(' · ')}>
            {info.loadSessions} with comparable weights
          </small>
        {/if}
      </button>
      <select aria-label={'Preference for ' + m.name}
        value={draft.excluded.includes(m.id) ? 'avoid' : draft.preferred.includes(m.id) ? 'prefer' : 'normal'}
        onchange={e => prefer(m.id,e.currentTarget.value)}>
        <option value="normal">Allow</option><option value="prefer">Prefer</option><option value="avoid">Avoid</option>
      </select>
      {#each ['kg','limit','reps','rpm'] as key}
        {const field = $derived(key as 'kg' | 'limit' | 'reps' | 'rpm')}
        {const relevant = $derived((!m.rehearses || field === 'limit') && (field === 'kg' || field === 'limit' ? m.bells : m[field]))}
        {const hint = $derived(field==='kg' ?
          loads?.logged ?? loads?.imported ?? info?.trainedKg :
          field === 'limit' ? undefined : info?.[field])}
        <label class={["value",{irrelevant: !relevant}]}>
          <span>{field}</span>
          {#if relevant}
            <input type="number" step={field === 'reps' ? 1 : 'any'} min={field === 'reps' || field === 'rpm' ? 1 : 0.1}
              max={field === 'reps' ? 200 : field === 'rpm' ? 100 : 500} inputmode="decimal"
              aria-label={m.name + ' ' + field} value={ref?.[field] ?? ''}
              placeholder={hint ? String(+hint.toFixed(1)) : '–'}
              onchange={e => setRef(m.id, field, e.currentTarget.value)} />
          {:else}–{/if}
        </label>
      {/each}
    </div>
  {/each}
  {#if !shown.length}<p class="muted">No matching exercises.</p>{/if}
</div>

<details>
  <summary>Match older exercise names · {draft.aliases.length} rules</summary>
  <p class="muted">The first match wins. Optional title and kg filters help distinguish single and double lifts. A pair normally uses total kg.</p>
  {#each draft.aliases as alias, i}
    <div class="alias">
      <label class="field">Old label<input required bind:value={alias.label} list="older-labels" /></label>
      <label class="field">Exercise
        <select bind:value={alias.movement}>
          {#each rules.movements as m}<option value={m.id}>{m.name}</option>{/each}
        </select>
      </label>
      <label class="field">Title contains<input value={alias.title ?? ''} onchange={e => alias.title = e.currentTarget.value || undefined} /></label>
      <label class="field">Logged kg<input type="number" step="any" min=".1" bind:value={alias.kg}/></label>
      <label class="check"><input type="checkbox" bind:checked={alias.perBell}/>Per bell</label>
      <button class="icon" type="button" aria-label={'Remove match ' + (i+1)} onclick={() => draft.aliases.splice(i,1)}><i class="ri-delete-bin-line" aria-hidden="true"></i></button>
    </div>
  {/each}
  <datalist id="older-labels">{#each history.unknown as [label]}<option value={label}></option>{/each}</datalist>
  <button class="ghost" type="button" onclick={() => draft.aliases.push({
    movement: rules.movements[0].id, label: '', perBell: false
  })}>Add match</button>
</details>

{#if editing !== undefined}
  <MovementForm movements={rules.movements} coaching={rules.coaching} existing={editing ?? undefined} onSave={save}
    onClose={() => editing = undefined}/>
{/if}

<style>
  .query { display: grid; grid-template-columns: minmax(0, 1fr) minmax(8rem, .45fr); gap: .6rem; }
  .table { max-height: 48dvh; overflow-y: auto; overscroll-behavior: contain; border-block: 1px solid var(--wod-line); }
  .row {
    display: grid; grid-template-columns: minmax(9rem, 1fr) 6.25rem repeat(4, minmax(3.2rem, .32fr));
    gap: .4rem; align-items: center; padding: .38rem .25rem;
  }
  .row + .row { border-top: 1px solid var(--color-border-soft); }
  .row.blocked { background: color-mix(in srgb, var(--wod-error) 7%, transparent); }
  .row.heading { padding-block: .7rem; position: sticky; top: 0; background: var(--color-surface-2); z-index: 1; }
  .edit { flex-direction: column; align-items: flex-start; text-align: left; gap: .1rem; padding: .1rem; overflow-wrap: anywhere; }
  .edit i { color: var(--wod-quiet); font-size: .77rem; margin-left: .35rem; }
  .edit small { font-size: .77rem; font-weight: 450; }
  .row input, .row select { padding-inline: .33rem; }
  .value span { display: none; }
  .irrelevant { color: var(--wod-quiet); }
  .alias { display: grid; grid-template-columns: 1fr 1.2fr 1fr 5rem auto auto; align-items: end; gap: .5rem; margin-block: .6rem; }
  @media (max-width: 1030px) {
    .alias { grid-template-columns: repeat(3,minmax(0,1fr)); }
  }
  @media (max-width: 760px) {
    .row { grid-template-columns: repeat(4,minmax(0,1fr)); }
    .edit { grid-column: span 2; }
    .row select { grid-column: span 2; }
    .heading, .irrelevant { display: none; }
    .value span { display: block; font-size: .77rem; color: var(--wod-quiet); text-transform: uppercase; }
  }
</style>
