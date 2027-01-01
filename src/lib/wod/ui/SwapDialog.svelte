<script lang="ts">
  import { modal } from '$lib/actions/modal'
  import { clock, type Block, type Movement, type Sheet } from '../model'
  import { alternatives, roles, stationCue, type Context } from '../prescribe'
  import { secondsIn } from '../plan'
  import { sameClockSwaps } from '../adapt'
  import { swap } from '../edit'
  import { flowGroup, rehearsalFor } from '../sequences'
  import { targetText, weightText } from '../explain'

  let { ctx, sheet, block, index, label, onSelect, onClose }: {
    ctx:Context, sheet:Sheet, block:Block, index:number, label:string,
    onSelect:(b:Block)=>void, onClose:()=>void
  } = $props()
  let query = $state('')
  const m = $derived(ctx.movements.get(block.stations[index].id)!)
  const f = $derived(ctx.formats.get(block.format)!)
  const current = $derived(secondsIn(block,ctx))
  const purpose = $derived(f.sequence ? flowGroup(m,block.role) : roles[block.role])
  const recommended = $derived(sameClockSwaps(ctx,block,index))
  const choices = $derived.by(() => {
    const pool = alternatives(ctx,block,index).filter(a => a.id !== m.id)
    const others = pool.filter(a=>!recommended.includes(a)).sort((a,b)=>a.name.localeCompare(b.name))
    return [...recommended,...others].flatMap(move=>{
      let draft: Block
      try { draft = swap(ctx,block,index,move.id) } catch { return [] }
      const s = draft.stations[index]
      if (move.rehearses) {
        const trial = rehearsalFor(ctx,move,sheet.blocks)
        if (!trial.linked || move.bells && !trial.kg) return []
        if (trial.kg) s.kg = trial.kg
      }
      const delta = secondsIn(draft,ctx) - current
      const summary = [targetText(ctx,draft,s),weightText(move,s)].filter(Boolean).join(' · ')
      const group = delta ? 2 : (recommended.includes(move) || f.sequence) ? 0 : 1
      return [{move,draft,delta,summary,group}]
    })
  })
  const groups = $derived([
    f.sequence ? 'Same purpose and timer' : 'Closest matches · same timer',
    'Other compatible movements · same timer',
    'Changes the timer'
  ])
  const visible = (item: Movement) => [item.name,...item.patterns,...item.aliases].join(' ').toLowerCase().includes(query.trim().toLowerCase())
</script>

<div class="shade"></div>
<div role="dialog" aria-modal="true" aria-labelledby="swap-heading"
  {@attach modal(() => ({ onClose, initialFocus: choices.length > 6 ? 'input' : 'first' }))}>
  <header>
    <div>
      <span class="tagline">{label} · {purpose}</span>
      <h2 id="swap-heading">Replace {m.name}</h2>
    </div>
    <button class="icon" aria-label="Close exercise picker" onclick={onClose}><i class="ri-close-line" aria-hidden="true"></i></button>
  </header>
  {#if choices.length > 6}
    <input type="search" aria-label="Search replacements" placeholder="Search by name or movement pattern" bind:value={query}/>
  {/if}
  {#if m.range}
    <p class="muted">{ctx.rules.coaching?.areas.find(a=>a.id===m.range?.area)?.name} · {m.range.mode==='hold' ?
      'Holds keep the same time per side.' : 'Choose an active movement for this range.'}</p>
  {:else if f.sequence === 'warmup'}
    <p class="muted">Options match this warm-up step and today’s equipment.</p>
  {:else if block.role === 'sport' || block.role === 'strength'}
    <p class="muted">Targets use your current profile. Unlocked warm-up drills follow the new lift.</p>
  {/if}
  <div class="list">
    {#each groups as title, n}
      {const rows = $derived(choices.filter(row=>row.group === n && visible(row.move)))}
      {#if rows.length}
        <section role="group" aria-label={n===0 ? 'Same timer swaps for ' + m.name : title}>
          <h3>{title}</h3>
          {#each rows as {move,draft,delta,summary}}
            <button type="button" class="option" aria-label={'Choose ' + move.name}
              data-movement={move.id} onclick={()=>onSelect(draft)}>
              <span class="name">{move.name}</span>
              <span class="facts">{summary}{#if delta}<b>{delta > 0 ? '+' : '−'}{clock(Math.abs(delta))}</b>{/if}</span>
              <span class="instruction">{stationCue(move,draft.stations[index])}</span>
            </button>
          {/each}
        </section>
      {/if}
    {/each}
    {#if !choices.length}
      <p>No compatible replacements for this step. Change your filters or regenerate the block.</p>
    {:else if !choices.some(row=>visible(row.move))}
      <p>No matches in this block. Try a shorter search.</p>
    {/if}
  </div>
</div>

<style>
  .shade { position:fixed; inset:0; z-index:90; background:rgb(8 14 25 / .45); }
  [role=dialog] {
    position:fixed; z-index:91; top:50%; left:50%; transform:translate(-50%,-50%);
    width:min(38rem,calc(100vw - 1.3rem)); max-height: min(45rem,90dvh);
    display:flex; flex-direction:column; gap:.75rem; background:var(--wod-paper);
    color:var(--color-text-primary); box-shadow:var(--shadow-card);
    border:1px solid var(--wod-line); border-radius:var(--radius-control); padding:1.15rem;
    overflow-wrap:anywhere; text-align:left;
  }
  header { display:flex; justify-content:space-between; align-items:start; gap:.65rem; }
  h2 { font-size:1.36rem; letter-spacing:-.025em; margin-top:.15rem; }
  .list { overflow:auto; overscroll-behavior:contain; min-height:0; }
  section + section { margin-top:.75rem; }
  h3 {
    position:sticky; top:0; z-index:1; padding:.45rem .6rem; font-size:.8rem;
    color:var(--color-text-secondary); background:var(--color-surface-3); font-weight:600;
  }
  .option {
    display:grid; grid-template-columns:minmax(0,1fr) auto; gap:.22rem .75rem; justify-items:start;
    border-bottom:1px solid var(--wod-line); border-radius:0; padding:.75rem .6rem;
    width:100%; text-align:left; font-size:.93rem; line-height:1.4;
  }
  .option:focus-visible { outline-offset:-2px; }
  .facts { color:var(--accent-ink); font-size:.82rem; }
  .facts b { color:var(--wod-warn); margin-left:.6rem; }
  .instruction { grid-column:1/-1; color:var(--wod-quiet); font-size:.82rem; font-weight:440; }
  @media(max-width:540px){
    [role=dialog] { top:auto; bottom:.5rem; transform:translateX(-50%); padding:.85rem; }
    .option { grid-template-columns:1fr; }
  }
</style>
