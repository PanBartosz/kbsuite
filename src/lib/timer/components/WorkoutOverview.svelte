<script>
  import { targetLabel } from '../lib/workoutTargets'
  import DrillList from './DrillList.svelte'
  import { onMount } from 'svelte'
  import { modal } from '$lib/actions/modal'

  /**
   * @typedef {Object} Props
   * @property {any} [timeline]
   * @property {string} [title]
   * @property {any} [activeIndex]
   * @property {boolean} [completed]
   * @property {boolean} [running]
   * @property {boolean} [paused]
   * @property {number} [remainingSeconds]
   * @property {any} [onClose]
   */

  /** @type {Props} */
  let {
    timeline = [],
    title = 'Workout',
    activeIndex = -1,
    completed = false,
    running = false,
    paused = false,
    remainingSeconds = 0,
    onClose = () => {}
  } = $props();
  let list = $state()

  const duration = (seconds) => {
    const total = Math.max(0, Math.ceil(seconds))
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
  }
  const typeLabel = (type) => ({ work: 'Work', rest: 'Rest', prep: 'Prepare',
    transition: 'Transition', roundRest: 'Round rest', roundTransition: 'Next round' })[type] ?? type
  const showCurrent = () => {
    const row = list?.querySelector('[aria-current="step"]')
    if (row) list.scrollTop = Math.max(0, row.offsetTop - 8)
  }
  // Scroll once on opening. Leave the user's scroll position alone during ticks.
  onMount(showCurrent)
</script>

<div class="overview-backdrop"></div>
<div class="workout-overview" role="dialog" aria-modal="true" aria-labelledby="workout-overview-title"
  tabindex="-1" {@attach modal(() => ({ onClose }))}>
  <header>
    <div>
      <p class="eyebrow">Full workout · {timeline.length} phases</p>
      <h2 id="workout-overview-title">{title}</h2>
    </div>
    <button type="button" class="ghost" onclick={onClose} aria-label="Close workout overview">Close</button>
  </header>
  <div class="overview-status">
    <span>{completed ? 'Workout complete' : running ? 'Timer continues running' : paused ? 'Timer paused' : 'Ready to start'}
      {#if !completed} · {duration(remainingSeconds)} left{/if}</span>
    {#if activeIndex >= 0}<button type="button" class="ghost" onclick={showCurrent}>Current phase</button>{/if}
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users must be able to scroll the workout list.) -->
  <div class="phase-list" bind:this={list} role="region" tabindex="0" aria-label="All workout phases">
  <ol>
    {#each timeline as phase, index (phase.id)}
      <li class={{ current: index === activeIndex, done: completed || index < activeIndex }}
        aria-current={index === activeIndex ? 'step' : undefined}>
        <span class="phase-number" aria-hidden="true">{completed || index < activeIndex ? '✓' : index + 1}</span>
        <div class="phase-info">
          <span class="phase-type">{typeLabel(phase.type)}{index === activeIndex ? ' · Now' : ''}
            {completed || index < activeIndex ? ' · Done' : ''}</span>
          <strong>{phase.label}</strong>
          {#if phase.metadata?.roundLabel}<span class="phase-detail">{phase.metadata.roundLabel}</span>{/if}
          {#if targetLabel(phase.metadata)}
            <span class="phase-detail">{targetLabel(phase.metadata)}</span>
          {/if}
          {#if phase.metadata?.cue}
            <details class="instructions"><summary>Instructions</summary>{phase.metadata.cue}</details>
          {/if}
          {#each phase.metadata?.tasks ?? [] as task}
            <span class="phase-detail">{task.label} · {targetLabel(task)}</span>
          {/each}
          {#if phase.metadata?.drills}
            <DrillList drills={phase.metadata.drills} compact />
          {/if}
        </div>
        <span class="phase-duration">{duration(phase.duration)}</span>
      </li>
    {/each}
  </ol>
  </div>
  <footer><button type="button" class="primary" onclick={onClose}>Back to workout</button></footer>
</div>

<style>
  .instructions { color:var(--color-text-secondary);font-size:.9rem;line-height:1.45; }
  .instructions summary { color:var(--accent-ink);cursor:pointer; }
  .overview-backdrop { position: fixed; inset: 0; z-index: 1100; background: rgb(0 0 0 / 65%); }
  .workout-overview {
    position: fixed; z-index: 1101; inset: 50% auto auto 50%; transform: translate(-50%, -50%);
    width: min(40rem, calc(100vw - 1rem)); max-height: calc(100dvh - 1rem);
    display: flex; flex-direction: column; gap: 0.75rem; padding: 1rem;
    box-sizing: border-box; border: 1px solid var(--color-border); border-radius: var(--radius-card);
    background: var(--color-surface-1); color: var(--color-text-primary); text-align: left;
  }
  header { display: flex; align-items: flex-start; justify-content: space-between; gap: 0.75rem; }
  header > div { min-width: 0; }
  h2 { margin: 0.25rem 0 0; font-size: 1.2rem; overflow-wrap: anywhere; }
  .eyebrow { margin: 0; color: var(--color-text-secondary); font-size: 0.8rem; }
  button {
    min-height: 48px; flex-shrink: 0; padding: 0.6rem 1rem; border-radius: var(--radius-control);
    border: 1px solid var(--color-border); font: inherit; font-size: 0.9rem; font-weight: 600;
    background: var(--color-surface-2); color: var(--color-text-primary); cursor: pointer;
  }
  button:hover { border-color: var(--color-accent); }
  button.primary { background: var(--color-accent); color: var(--color-on-accent); border-color: var(--color-accent); }
  .overview-status { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; font-size: 0.85rem; color: var(--color-text-secondary); }
  .phase-list { position: relative; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
  ol { list-style: none; padding: 0; margin: 0; }
  li { display: flex; align-items: center; gap: 0.75rem; padding: 0.8rem 0.5rem; border: 1px solid transparent; border-bottom-color: var(--color-border); }
  li.current { border-color: var(--color-accent); border-radius: var(--radius-control); background: var(--color-surface-2); }
  .phase-number { width: 1.5rem; flex-shrink: 0; color: var(--color-text-muted); font-variant-numeric: tabular-nums; }
  .phase-info { display: flex; flex-direction: column; gap: 0.2rem; flex: 1; min-width: 0; }
  .phase-info strong { font-size: 0.95rem; overflow-wrap: anywhere; }
  .phase-type, .phase-detail { color: var(--color-text-secondary); font-size: 0.75rem; }
  .current .phase-type { color: var(--color-accent); font-weight: 700; }
  .done .phase-info strong { color: var(--color-text-secondary); }
  .phase-duration { font-variant-numeric: tabular-nums; flex-shrink: 0; }
  footer button { width: 100%; }
  @media (max-height: 500px) {
    .workout-overview { gap: 0.25rem; padding: 0.5rem 0.75rem; }
    footer { display: none; }
  }
</style>
