<script lang="ts">
  import { tick, untrack } from 'svelte'
  import type { Context } from '../prescribe'
  import type { Equipment, Request } from '../model'
  import { readSizes } from '../profile'

  let { ctx, onChange }: {
    ctx: Context
    onChange: (patch: Partial<Request>) => Promise<void>
  } = $props()

  const extras = $derived([...new Set([...ctx.profile.equipment, ...ctx.rules.movements.flatMap(m => m.equipment)])].sort())
  const initial = untrack(() => ctx.athlete)
  let singles = $state(initial.singles.join(', '))
  let pairs = $state(initial.pairs.join(', '))
  let selected = $state([...initial.equipment])
  let error = $state('')
  let adaptive = $state(false)
  const isConstrained = $derived(ctx.request.goal !== 'auto' || ctx.request.format || ctx.request.focus)

  function setFields(rack: Equipment) {
    singles = rack.singles.join(', ')
    pairs = rack.pairs.join(', ')
    selected = [...rack.equipment]
    error = ''
  }
  async function apply(reset = false) {
    try {
      error = ''
      const rack = reset ? undefined : {
        singles: readSizes(singles), pairs: readSizes(pairs), equipment: selected.slice()
      }
      const previous = ctx.request
      await onChange({ rack, ...(adaptive ? {goal:'auto',focus:'',format:''} : {}) })
      await tick()
      if (previous !== ctx.request) setFields(ctx.athlete)
      else error = 'The equipment could not be applied. Check the goal, filters and locked blocks.'
    } catch (e) { error = e instanceof Error ? e.message : 'Review your weights.' }
  }
</script>

<form onsubmit={e=>{e.preventDefault(); apply()}}>
  <p class="muted">Change the equipment for this WOD only. Enter a list or a range like 8-20/2.</p>
  <div class="line shortcuts">
    <button class="ghost" type="button" onclick={()=>setFields({ singles:[], pairs:[], equipment:[] })}>Bodyweight</button>
    <button class="ghost" type="button" onclick={()=>setFields({ ...ctx.profile,pairs:[],equipment:[] })}>Singles only</button>
  </div>
  <label class="field">Single bells today (kg)<input bind:value={singles} placeholder="None"/></label>
  <label class="field">Matching pairs today (kg each)<input bind:value={pairs} placeholder="None"/></label>
  {#if extras.length}
    <div class="line gear">
      {#each extras as item}
        <label class="check"><input type="checkbox" value={item} bind:group={selected}/>{item.replaceAll('-', ' ')}</label>
      {/each}
    </div>
  {/if}
  {#if isConstrained}
    <label class="check"><input type="checkbox" bind:checked={adaptive} />Let the goal & format adapt</label>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <div class="line">
    <button class="primary" type="submit">Apply for today</button>
    <button class="link" type="button" onclick={()=>ctx.request.rack ? apply(true) : setFields(ctx.profile)}>Reset</button>
  </div>
</form>

<style>
  form { margin-top: .75rem; font-size: .82rem; display:grid; gap: .6rem; grid-template-columns: minmax(0,1fr); }
  .gear { gap:.15rem .75rem; }
  .shortcuts button { font-size: .78rem; padding-inline: .5rem; }
  .gear label { overflow-wrap: anywhere; min-height: 1.85rem; }
</style>
