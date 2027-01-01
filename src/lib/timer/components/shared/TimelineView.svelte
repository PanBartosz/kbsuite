<script lang="ts">
  import PhaseQueue from '$lib/timer/components/PhaseQueue.svelte'

  interface Props {
    phases?: any[];
    activeIndex?: any;
    title?: string;
  }

  let { phases = [], activeIndex = -1, title = 'Timeline' }: Props = $props();
</script>

<section class="timeline-view">
  <div class="timeline-view__header">
    <h3>{title}</h3>
  </div>
  <PhaseQueue phases={phases} activeIndex={activeIndex} />
</section>

<style>
  .timeline-view {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
  }
  .timeline-view__header h3 {
    margin: 0;
    font-size: 1rem;
    color: var(--color-text-primary, #e2e8f0);
  }
  :global(.phase-queue) {
    width: 100%;
  }
</style>
