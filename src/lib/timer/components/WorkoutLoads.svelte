<script lang="ts">
  import { modal } from '$lib/actions/modal'
  import type { LoadGroup } from '../lib/workoutLoads'
  import type { WodPlan } from '../../wod/plan'
  import { onMount } from 'svelte'

  let { groups, plan, onApply, onClose }: {
    groups: LoadGroup[]
    plan: WodPlan
    onApply: (changes: Map<string, number | null>) => void
    onClose: () => void
  } = $props()
  let values = $state<Record<string, string>>({})
  let error = $state('')
  let checks = $state.raw<typeof import('../../wod/loadChecks')>()
  onMount(()=>{
    if (plan?.wod?.version===1) import('../../wod/loadChecks').then(module=>checks=module)
      .catch(()=>error='Check that each warm-up weight is lighter than the main lift.')
  })
  const links = $derived(checks?.trialLinks(plan))
  const warnings = $derived(links && checks ? checks.checkTrials(links,groups,values) : [])
  function apply(event: SubmitEvent) {
    event.preventDefault()
    try {
      onApply(new Map(Object.entries(values).map(([k,v]) => [k, v === '' ? null : Number(v)])))
    } catch (e) {
      error = e instanceof Error ? e.message : 'Check the weights.'
    }
  }
</script>

<div class="shade"></div>
<div role="dialog" aria-modal="true" aria-label="My loads" {@attach modal(() => ({ onClose }))}>
<form onsubmit={apply}>
  <header>
    <h2>My loads</h2>
    <button class="ghost" type="button" onclick={onClose}>Cancel</button>
  </header>
  <p>Set kg per bell for all matching sets and both sides. Changes stay in this timer. Clear a value to leave it open.</p>
  <div class="items">
    {#each groups as group (group.key)}
      <label>
        <span>{group.label}</span>
        <span>{group.bells} ×</span>
        <input aria-label={group.label + ' kg per bell'} type="number" step="any" min="0.1" max="500" inputmode="decimal"
          placeholder={group.mixed ? 'Varies' : 'Open'}
          value={values[group.key] ?? group.kg ?? ''}
          oninput={event => values[group.key] = event.currentTarget.value} />
        <span>kg</span>
      </label>
      {#each warnings.filter(item=>item.trial.key===group.key) as {main}}
        <p role="status">This trial is as heavy as or heavier than {main.label} ({main.kg} kg per bell).
          <button type="button" class="ghost" onclick={()=>values[group.key]=''}>Clear trial weight</button>
        </p>
      {/each}
    {/each}
  </div>
  {#if error}<p role="alert">{error}</p>{/if}
  <footer>
    <button type="button" class="ghost" onclick={() => values = Object.fromEntries(groups.map(g => [g.key, '']))}>Clear all</button>
    <button type="submit" class="primary" disabled={!Object.keys(values).length}>Apply to this session</button>
  </footer>
</form>
</div>

<style>
  .shade { position: fixed; inset: 0; background: rgb(0 0 0 / 55%); z-index: 1150; }
  form {
    position: fixed; z-index: 1151; inset: 50% auto auto 50%; transform: translate(-50%, -50%);
    width: min(30rem, calc(100vw - 1.5rem)); max-height: 92dvh; display: flex; flex-direction: column;
    background: var(--color-surface-1); border-radius: var(--radius-card);
    border: 1px solid var(--color-border); color: var(--color-text-primary); padding: 1.2rem; gap: .85rem;
  }
  header, footer { display: flex; gap: .5rem; justify-content: space-between; align-items: center; flex-wrap: wrap; }
  h2, p { margin: 0; }
  p { color: var(--color-text-muted); font-size: .88rem; }
  .items { overflow: auto; }
  label { display: grid; align-items: center; grid-template-columns: minmax(0, 1fr) auto 5.5rem auto; gap: .55rem;
    padding: .6rem 0; border-top: 1px solid var(--color-border-soft); font-size: .94rem; overflow-wrap: anywhere; }
  input { width: 100%; padding: .5rem; border: 1px solid var(--color-border); border-radius: var(--radius-control);
    background: var(--color-bg); color: var(--color-text-primary); }
</style>
