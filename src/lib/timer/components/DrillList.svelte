<script lang="ts">
  import { drillList } from '../lib/drills'

  let { drills, compact = false }: { drills: Parameters<typeof drillList>[0], compact?: boolean } = $props()
  const rows = $derived(drillList(drills))
</script>

<ol class={['drill-list', { compact }]} aria-label="Suggested drills" style:--rows={rows.length}>
  {#each rows as row, i}
    <li>
      {#snippet line()}
        <span class="number">{i + 1}</span>
        <span class="name">{row.name}</span>
        <strong>{row.dose}</strong>
      {/snippet}
      {#if row.cues.length}
        <details>
          <summary>{@render line()}<i class="ri-arrow-down-s-line" aria-hidden="true"></i></summary>
          {#each row.cues as cue}<p>{cue}</p>{/each}
        </details>
      {:else}
        <div>{@render line()}</div>
      {/if}
    </li>
  {/each}
</ol>

<style>
  .drill-list {
    min-width: 0;
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--color-text-primary);
    font-size: clamp(1.05rem, min(1.84vw, 24dvh / var(--rows)), 2.6rem);
    line-height: 1.18;
    align-self: center;
    max-height: 55dvh;
    overflow-y: auto;
    overscroll-behavior: contain;
    text-align: left;
    scrollbar-width: thin;
    font-variant-numeric: tabular-nums;
  }
  li + li { border-top: 1px solid var(--color-border); }
  summary, li > div {
    display: grid;
    grid-template-columns: 1.35em minmax(0, 1fr) auto .9em;
    align-items: center;
    gap: .45em;
    padding: .36em .15em;
    list-style: none;
    overflow-wrap: anywhere;
  }
  summary { cursor: pointer; }
  summary::-webkit-details-marker { display:none; }
  summary:focus-visible { outline-offset: -2px; }
  summary:hover, details[open] { background:var(--color-surface-2); }
  details[open] i { transform:rotate(180deg); }
  .number, i { color:var(--color-text-muted); font-size:.8em; text-align:center; }
  .name { font-weight:550; }
  strong { text-align:right; font-size:.93em; text-wrap:balance; color:var(--accent-ink); }
  p { margin:0; padding: 0 1rem .5em 2.4em; line-height:1.35; color:var(--color-text-secondary); font-size:.85em; }
  .compact { font-size:.94rem; max-height:none; width:100%; overflow:visible; }
  .compact summary, .compact li > div { grid-template-columns: 1.3em 1fr .9em; gap:.1em .45em; }
  .compact strong { grid-area: 2 / 2; text-align:left; }
  @media (max-width: 900px) {
    .drill-list { font-size:1rem; max-height:42dvh; }
    .drill-list.compact { max-height:none; }
    summary, li > div { grid-template-columns: 1.2em minmax(0, 1fr) minmax(4em, 37%) .85em; min-height:44px; gap:.35em; }
  }
  @media (orientation:landscape) and (max-height:600px) {
    .drill-list:not(.compact) { max-height: 38dvh; font-size:.9rem; }
  }
</style>
