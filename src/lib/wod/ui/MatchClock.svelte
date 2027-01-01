<script lang="ts">
  import { modal } from '$lib/actions/modal'
  import { matchClock } from '../adapt'
  import { clock, type Sheet, type Station } from '../model'
  import { sheetSeconds } from '../plan'
  import { targetText, weightText } from '../explain'
  import { clockBudget } from '../sequences'
  import type { Context } from '../prescribe'

  let { ctx, sheet, onClose, onApply }: {
    ctx: Context, sheet: Sheet, onClose: () => void, onApply: (value: Sheet) => void
  } = $props()
  let choices = $state<Record<string,string>>({})
  const proposal = $derived(matchClock(ctx,sheet,choices))
  const result = $derived(proposal.result)
  const changed = $derived(proposal.changes.length || result.firstSide !== sheet.firstSide || result.effort !== sheet.effort)
  const duration = $derived(sheetSeconds(sheet,ctx))
  const budget = $derived(clockBudget(ctx,ctx.rules.goals.find(g=>g.id === sheet.goal)!,sheet))
  const label = (s:Station,index:number) => {
    const m = ctx.movements.get(s.id)!
    const trial = m.rehearses && s.reps ? m.side==='switch' ? s.reps/2+' reps / side' : s.reps+' reps' : ''
    return [targetText(ctx,sheet.blocks[index],s),trial,weightText(m,s)].filter(Boolean).join(' · ')
  }
</script>

<div class="shade"></div>
<div role="dialog" aria-modal="true" aria-labelledby="fit-title" {@attach modal(() => ({ onClose }))}>
  <header class="line apart">
    <h2 id="fit-title">Match my profile</h2>
    <button class="icon" aria-label="Close changes" onclick={onClose}><i class="ri-close-line" aria-hidden="true"></i></button>
  </header>
  <div class="content">
    <p>Keep all intervals, rounds and breaks. Use your own weights and lower targets where needed. Review any swaps before applying.</p>
    <div class="line facts">
      <strong><i class="ri-timer-line" aria-hidden="true"></i> {clock(duration)}</strong>
      <span>RPE {sheet.effort !== result.effort ? sheet.effort + ' → ' : ''}{result.effort}</span>
      <span>First side · {sheet.firstSide !== result.firstSide ? sheet.firstSide + ' → ' : ''}{result.firstSide}</span>
    </div>
    {#if duration > budget}
      <p class="alert-note">This clock is longer than your suggested {clock(budget)} today. Rest through extra intervals or shorten the session.</p>
    {/if}
    {#each proposal.changes as item (item.key)}
      <div class="diff">
        <strong class="letter">{item.key}</strong>
        <div>
          <strong>{ctx.movements.get(item.before.id)?.name}</strong>
          <small>{label(item.before,item.blockIndex)}</small>
        </div>
        <i class="ri-arrow-right-line" aria-label="changes to"></i>
        <div>
          {#if item.replacements.length > 1}
            <select aria-label={'Replacement for ' + item.key} value={item.after.id}
              onchange={e => choices[item.key] = e.currentTarget.value}>
              {#each item.replacements as m}<option value={m.id}>{m.name}</option>{/each}
            </select>
          {:else}
            <strong>{ctx.movements.get(item.after.id)?.name}</strong>
          {/if}
          <small>{label(item.after,item.blockIndex)}</small>
        </div>
      </div>
    {/each}
    {#if !changed && !proposal.issues.length && !proposal.warnings.length && duration<=budget}
      <p>Your targets already match this profile.</p>
    {/if}
    {#each proposal.warnings as note}<p class="alert-note">{note}</p>{/each}
    {#each proposal.issues as problem}<p class="alert-note">{problem}</p>{/each}
  </div>
  <footer class="line apart">
    <button class="ghost" onclick={onClose}>Cancel</button>
    <button class="primary" disabled={!changed || !!proposal.issues.length} onclick={() => onApply(result)}>Apply to draft</button>
  </footer>
</div>

<style>
  .shade { position: fixed; inset: 0; z-index: 90; background: rgb(0 0 0 / 55%); }
  [role=dialog] {
    position: fixed; inset: 50% auto auto 50%; transform: translate(-50%, -50%); z-index: 91;
    width: min(41rem, calc(100vw - 1rem)); padding: clamp(.85rem, 3vw, 1.5rem); background: var(--wod-paper);
    border-radius: var(--radius-card); border: 1px solid var(--wod-line); max-height: 92dvh;
    display: grid; grid-template-rows: auto minmax(0,1fr) auto; gap: .8rem;
  }
  .content { font-size: .88rem; overflow: auto; line-height: 1.45; }
  p { margin-bottom: .6rem; }
  .facts { margin: .85rem 0; column-gap: 1rem; }
  .diff { display: grid; grid-template-columns: 2rem 1fr auto 1fr; align-items: center; gap: .65rem;
    padding: .8rem 0; border-top: 1px solid var(--wod-line); overflow-wrap: anywhere; }
  .diff div { min-width: 0; display: grid; gap: .15rem; }
  .diff select { min-height: 2rem; }
  .diff i, .letter, .facts strong { color: var(--accent-ink); }
  footer { padding-top: .8rem; border-top: 1px solid var(--wod-line); }
  @media(max-width: 480px) {
    .diff { grid-template-columns: 2rem minmax(0,1fr); gap: .35rem; }
    .diff i { justify-self: center; transform: rotate(90deg); }
    .diff div:nth-child(2) { color: var(--wod-quiet); }
  }
</style>
