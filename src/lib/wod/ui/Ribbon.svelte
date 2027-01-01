<script lang="ts">
  import type { WodPlan } from '../plan'
  import { clock } from '../model'
  import { roles } from '../prescribe'
  import { computePlanTotals } from '$lib/timer/lib/planTotals'

  let { plan, onSelect }: { plan: WodPlan, onSelect: (index: number) => void } = $props()
  let totals = $derived(computePlanTotals(plan))
  let segments = $derived.by(() => {
    let elapsed = plan.preStartSeconds
    return plan.rounds.map((round,i) => {
      const start = elapsed
      const sets: { start: number, width: number }[] = []
      for (let cycle = 0; cycle < round.repetitions; cycle++) {
        for (const set of round.sets) {
          sets.push({ start: elapsed - start, width: set.workSeconds })
          elapsed += set.workSeconds + (set.restSeconds || 0)
        }
        if (cycle + 1 < round.repetitions) elapsed += round.restAfterSeconds
      }
      const duration = elapsed - start
      elapsed += round.transitionAfterSeconds
      const title = round.role === 'prep' ? 'Warm-up' : round.role === 'sport' ? 'GS' : roles[round.role]
      return { title, role: round.role, start, duration, letter: String.fromCharCode(i + 65), sets }
    })
  })
</script>

<div class="ribbon">
  <div class="track" role="group" aria-label="Session timeline">
    {#each segments as segment, i}
      <button onclick={() => onSelect(i)} style:--paint={'var(--phase-' + segment.role + ')'}
        style:left={segment.start * 100 / totals.total + '%'} style:width={segment.duration * 100 / totals.total + '%'}
        aria-label={'Jump to ' + segment.letter + ', ' + segment.title + ', ' + clock(segment.duration)}
        title={segment.title + ' · starts at ' + clock(segment.start) + ' · ' + clock(segment.duration)}>
        <svg viewBox={'0 0 ' + segment.duration + ' 32'} width="100%" height="32" fill="currentColor" preserveAspectRatio="none" aria-hidden="true">
          {#each segment.sets as set}
            <rect x={set.start} y="0" width={set.width} height="32" vector-effect="non-scaling-stroke" />
          {/each}
        </svg>
        <span><b>{segment.letter}</b><em>{segment.title}</em><time>{clock(segment.start)}</time></span>
      </button>
    {/each}
  </div>
  <div class="key">
    <span><i></i> {clock(totals.work)} in work windows</span>
    <span><i class="break"></i> {clock(totals.rest)} rest & transitions</span>
    <strong>{clock(totals.total)}</strong>
  </div>
</div>

<style>
  .ribbon { margin: .25rem 0 .45rem; }
  .track {
    position: relative; height: 54px;
    background: repeating-linear-gradient(120deg, var(--color-border) 0 1px, transparent 1px 5px) 0 22px / 100% 32px no-repeat;
  }
  .track button {
    display: block; position: absolute; top: 0; min-height: 0; min-width: 0; height: 54px; padding: 22px 0 0;
    container-type: inline-size; border-radius: 0; border: 0; color: var(--paint); text-align: left; background: transparent;
  }
  .track button:hover { background: color-mix(in srgb, currentColor 12%, transparent); }
  .track button:hover svg { opacity: .8; }
  .track button span {
    display: block; width: 100%; overflow: hidden; position: absolute; top: 0; font-size: .73rem;
    color: var(--color-text-secondary); white-space: nowrap; font-family: var(--font-display);
  }
  .track button b { color: var(--paint); margin-right: .25rem; }
  .track em { font-style:normal; margin-right:.36rem; font-weight:650; }
  .track time { color:var(--wod-quiet); }
  @container (max-width: 139px) { .track button time { display:none; } }
  @container (max-width: 104px) { .track button em { display:none; } .track button time { display:inline; } }
  @container (max-width: 50px) { .track button time { display:none; } }
  @container (max-width: 10px) { .track button span { display: none; } }
  rect { stroke: var(--color-bg); stroke-width: 1.5px; }
  svg { display: block; }
  .key { display: flex; align-items: center; gap: .95rem; font-size: .76rem; margin-top: .5rem; color: var(--wod-quiet); }
  .key span { display: inline-flex; gap: .35rem; align-items: center; }
  .key i { width: .66rem; height: .66rem; background: var(--color-text-muted); flex-shrink: 0; }
  .key i.break { background: repeating-linear-gradient(120deg,var(--wod-quiet) 0 1px, transparent 1px 3px); }
  .key strong { margin-left: auto; font-size: .84rem; color: var(--color-text-secondary); }
  @media (max-width: 600px) {
    .key { font-size: .69rem; gap: .6rem; }
    .key strong { display: none; }
    .track button span { font-size: .69rem; }
  }
</style>
