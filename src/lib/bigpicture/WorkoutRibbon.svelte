<script lang="ts">
  import { buildRibbon, markerPosition, type RibbonPhase } from './ribbon'
  import type { PictureProgress } from './preferences'

  let { phases, index, fraction, complete, scale, onOpen }: {
    phases: RibbonPhase[]
    index: number
    fraction: number
    complete: boolean
    scale: Exclude<PictureProgress, 'simple'>
    onOpen: () => void
  } = $props()
  const map = $derived(buildRibbon(phases, scale))
  const position = $derived(markerPosition(map, index, fraction, complete))
  const current = $derived(phases[index]?.roundIndex)
  const pct = (n: number) => n + '%'
</script>

{#if map.total && map.blocks.length}
  <button type="button" class="ribbon" aria-label="Session timeline" aria-haspopup="dialog"
    title="Open workout overview" onclick={onOpen} style:--progress={pct(position)}>
    {#each map.blocks as block}
      <span class={['block', {active:block.index === current && !complete, past:complete || current > block.index}]}
        data-role={block.role}
        style:left={pct(block.start/map.total*100)} style:width={pct(block.width/map.total*100)}
        title={block.title + ' · ' + block.dose}>
        <span class="caption">
          <b>{block.index < 26 ? String.fromCharCode(65 + block.index) : block.index+1}</b>
          <strong>{block.title}</strong>
          <span>{block.dose}</span>
          {#if complete || current > block.index}<i class="ri-check-line" aria-label="Past block"></i>{/if}
        </span>
        <span class="track">
          {#each block.work as set}
            <span class={['piece',{current:set.index === index}]} style:left={pct(set.start/block.width*100)} style:width={pct(set.width/block.width*100)}>
              {#if set.label}<span>{set.label}</span>{/if}
            </span>
          {/each}
        </span>
      </span>
    {/each}
    <span class="shade"></span>
    {#if index >= 0 && !complete}<span class="marker"></span>{/if}
  </button>
{/if}

<style>
  .ribbon {
    --bar:clamp(16px,2.7dvh,30px);
    --label:clamp(14px,min(1.3vw,2.15dvh),24px);
    position:relative;display:block;width:100%;height:calc(var(--bar) + var(--label)*1.6);
    min-height:0;flex-shrink:0;isolation:isolate;padding:0;border:0;border-radius:0;text-align:left;
    background:repeating-linear-gradient(120deg,var(--color-border) 0 1.5px,transparent 1.5px 5.5px) 0 100%/100% var(--bar) no-repeat;
  }
  .ribbon:hover { filter:brightness(1.08); }
  .block {
    --paint:var(--phase-sport);
    position:absolute;top:0;bottom:0;container-type:inline-size;
  }
  .block[data-role="strength"] { --paint:var(--phase-strength); }
  .block[data-role="prep"] { --paint:var(--phase-prep); }
  .block[data-role="mobility"] { --paint:var(--phase-mobility); }
  .block[data-role="conditioning"] { --paint:var(--phase-conditioning); }
  .block[data-role="support"] { --paint:var(--phase-support); }
  .caption {
    position:absolute;inset:0 0 auto;display:flex;align-items:center;gap:.45em;font-size:var(--label);
    line-height:1.24;letter-spacing:-.02em;color:var(--color-text-secondary);white-space:nowrap;overflow:hidden;
  }
  .caption strong { font-weight:620;overflow:hidden;text-overflow:ellipsis; }
  .caption b,.caption i,.active strong { color:color-mix(in srgb,var(--paint) 60%,var(--color-text-primary)); }
  .caption span { font-size:.94em;font-weight:510;color:var(--color-text-secondary);margin-left:auto;padding-right:.3em; }
  .past .caption { opacity:.77 }
  .caption i { order:1;margin-right:.45em; }
  .track,.piece,.shade,.marker { position:absolute;bottom:0;height:var(--bar); }
  .track { width:100%;left:0;overflow:hidden; }
  .piece {
    container-type:inline-size;display:grid;place-items:center;
    background:color-mix(in srgb,var(--paint) 91%,var(--color-bg));border-radius:2px;
    box-shadow:inset -1px 0 var(--color-bg);color:var(--color-bg);font-weight:780;
  }
  .piece span { font-size:clamp(11px,calc(var(--bar)*.65),17px);line-height:1; }
  .piece.current { background:var(--paint); }
  .shade { left:0;width:var(--progress);background:var(--color-bg);opacity:.61;pointer-events:none; }
  .marker { left:var(--progress);transform:translateX(-50%);height:calc(var(--bar) + 6px);bottom:-3px;
    width:3px;background:var(--color-text-primary);box-shadow:0 0 0 1px var(--color-bg); }
  .current span { z-index:1; padding-inline:.23em; border-radius:.14em; color:inherit; background:inherit; }
  .marker::before { content:'';position:absolute;left:50%;transform:translateX(-50%);top:-1px;
    border:5px solid transparent;border-top:6px solid var(--color-text-primary); }
  @container (max-width:165px) { .caption span { display:none; } }
  @container (max-width:78px) { .caption strong,.caption i { display:none; } }
  @container (max-width:15px) { .caption,.piece span { display:none; } }
  @media(max-width:900px),(max-height:600px) {
    .ribbon { --bar:14px;--label:12px; }
  }
</style>
