<script lang="ts">
  interface Props {
    totals?: { work: number; rest: number; total: number };
    roundCount?: number;
    variant?: 'default' | 'mini' | 'compact';
  }

  let { totals = { work: 0, rest: 0, total: 0 }, roundCount = 0, variant = 'default' }: Props = $props();

  const formatDuration = (seconds?: number | null) => {
    if (variant === 'compact') {
      const t = Math.max(0, Math.round(Number(seconds) || 0))
      return Math.floor(t/60) + ':' + String(t%60).padStart(2,'0')
    }
    const safe = Number(seconds)
    if (!Number.isFinite(safe) || safe <= 0) return '0s'
    const mins = Math.floor(safe / 60)
    const secs = Math.round(safe % 60)
    if (mins <= 0) return `${secs}s`
    return `${mins}m ${secs}s`
  }
</script>

<section class={['overview',variant]}>
  <h3>Session overview</h3>
  <div class="overview__grid">
    <div class="overview__item">
      <span>Total work</span>
      <strong>{formatDuration(totals.work)}</strong>
    </div>
    <div class="overview__item">
      <span>Total rest</span>
      <strong>{formatDuration(totals.rest)}</strong>
    </div>
    <div class="overview__item">
      <span>Rounds</span>
      <strong>{roundCount}</strong>
    </div>
    <div class="overview__item">
      <span>Total time</span>
      <strong>{formatDuration(totals.total)}</strong>
    </div>
  </div>
</section>

<style>
  .overview {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .overview.mini {
    gap: 0.35rem;
  }
  .overview h3 {
    margin: 0;
    font-size: 1rem;
  }
  .overview.mini h3 {
    font-size: 0.95rem;
    opacity: 0.9;
  }
  .overview__grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: .75rem;
  }
  @container (max-width: 430px) {
    .overview__grid { grid-template-columns: 1fr 1fr; }
  }
  .overview__item {
    padding: .35rem 0;
    font-variant-numeric: tabular-nums;
  }
  .overview__item span {
    color: var(--color-text-secondary);
    font-size: .82rem;
  }
  .overview__item strong {
    display: block;
    font-size: 1.2rem;
  }
  @container (min-width: 290px) and (max-width: 430px) {
    .compact .overview__grid { grid-template-columns: repeat(4, minmax(0,1fr)); gap: .3rem; }
    .compact .overview__item span { font-size: .73rem; white-space: nowrap; }
    .compact .overview__item strong { font-size: 1.15rem; }
  }
  .overview.mini .overview__item strong {
    font-size: 1.05rem;
  }
</style>
