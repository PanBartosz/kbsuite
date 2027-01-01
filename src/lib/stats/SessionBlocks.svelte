<script lang="ts">
  import type { PlannedSummaryBlock } from '$lib/timer/lib/planSummary'

  let { blocks, compact = false, showSingle = false }: {
    blocks: PlannedSummaryBlock[]
    compact?: boolean
    showSingle?: boolean
  } = $props()
</script>

<div class={['compact-summary', { compact }]}>
  {#each blocks as block}
    <div class="summary-block">
      <div class="summary-title">
        {#if block.count && block.count > 1}<span>{block.count} ×</span>{/if}
        {block.title}
      </div>
      {#if block.items.length}
        <div class="summary-items">
          {#each block.items as item}
            <span class="summary-chip">
              {#if item.label}<strong>{item.label}</strong>{/if}
              {#if showSingle || (item.count ?? 1) > 1}<span class="count">{item.count ?? 1} ×</span>{/if}
              {#if item.work}<span>{item.work}</span>{/if}
              {#if item.on || item.off}
                <span class="interval">
                  {#if item.on}<strong>{item.on}</strong>{/if}
                  {#if item.off}<span>/ {item.off}</span>{/if}
                </span>
              {:else if !item.label && !item.work}
                <span>{item.baseRaw}</span>
              {/if}
            </span>
          {/each}
        </div>
      {/if}
    </div>
  {/each}
</div>

<style>
  .compact-summary {
    display: grid;
    gap: .6rem;
    padding-top: .65rem;
    border-top: 1px solid var(--color-border);
    font-size: .9rem;
    color: var(--color-text-primary);
    overflow-wrap: anywhere;
  }
  .summary-title { font-weight: 640; }
  .summary-title span { color: var(--accent-ink); }
  .summary-items { display: flex; flex-wrap: wrap; gap: .35rem; margin-top: .25rem; }
  .summary-chip {
    display: inline-flex;
    align-items: baseline;
    flex-wrap: wrap;
    min-width: 0;
    gap: .2rem .55rem;
    border-radius: 5px;
    background: var(--color-surface-3);
    color: var(--color-text-secondary);
    font-size: .83rem;
    font-variant-numeric: tabular-nums;
    padding: .28rem .5rem;
  }
  strong, .count { color: var(--color-text-primary); font-weight: 600; }
  .interval { display: inline-flex; gap: .3rem; }
  .interval:not(:first-child) { border-left: 1px solid var(--color-border); padding-left: .55rem; }
  .compact { font-size: .84rem; gap: .4rem; margin-top: .45rem; }
  .compact .summary-chip { font-size: .8rem; padding: .16rem .4rem; }
</style>
