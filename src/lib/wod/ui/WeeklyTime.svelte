<script lang="ts">
  import type { MobilityLog } from '../history'
  import { sideTime } from '../mobility'
  let { log, target }: { log: MobilityLog, target: number } = $props()
</script>

<div class="weeks" aria-label="Confirmed hold time by week">
  {#each log.weeks.toReversed() as week, i}
    {const offset = $derived((log.weeks.length-i-1)*7)}
    <div>
      <span>{offset ? offset+'–'+(offset+6)+'d ago' : 'Last 7 days'}</span>
      <strong>{sideTime(week)}</strong>
      <div class="track" aria-hidden="true">
        <i style:width={Math.min(100,100*Math.min(week.left,week.right)/target)+'%'}></i>
      </div>
    </div>
  {/each}
</div>

<style>
  .weeks { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(7.7rem,100%),1fr)); gap:.8rem; margin:.75rem 0 1rem; }
  .weeks > div { display:grid; gap:.3rem; align-content:end; font-size:.78rem; font-variant-numeric:tabular-nums; }
  .weeks span { color:var(--color-text-secondary); }
  strong { font-weight:650; }
  .track { height:.28rem; background:var(--wod-line); }
  i { display:block; height:100%; background:var(--phase-mobility); }
</style>
