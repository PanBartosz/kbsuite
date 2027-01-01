<script>
  import { handGuide, targetLabel } from '../lib/workoutTargets'

  /**
   * @typedef {Object} Props
   * @property {() => void} [onToggleTimer]
   * @property {any} [activePhase]
   * @property {number} [phaseRemainingSeconds]
   * @property {number} [phaseRemainingMs]
   * @property {number} [phaseProgressPercent]
   * @property {number} [totalRemainingSeconds]
   * @property {number} [overallProgressPercent]
   * @property {any} [nextPhase]
   * @property {boolean} [isRunning]
   * @property {boolean} [isPaused]
   * @property {boolean} [showInlineSlot]
   * @property {boolean} [mobileWorkout]
   * @property {import('svelte').Snippet} [stats]
   * @property {import('svelte').Snippet} [inline]
   */

  /** @type {Props} */
  let {
    onToggleTimer,
    activePhase = null,
    phaseRemainingSeconds = 0,
    phaseRemainingMs,
    phaseProgressPercent = 0,
    totalRemainingSeconds = 0,
    overallProgressPercent = 0,
    nextPhase = null,
    isRunning = false,
    isPaused = false,
    showInlineSlot = false,
    mobileWorkout = false,
    stats,
    inline
  } = $props();

  const formatClock = (seconds) => {
    if (!Number.isFinite(seconds)) return '0:00'
    const safeSeconds = Math.max(Math.round(seconds), 0)
    const mins = Math.floor(safeSeconds / 60)
    const secs = safeSeconds % 60
    return `${mins}:${secs.toString().padStart(2, '0')}`
  }

  const labelForPhaseType = (type) => {
    switch (type) {
      case 'prep':
        return 'Get ready'
      case 'work':
        return 'Work'
      case 'rest':
        return 'Rest'
      case 'transition':
        return 'Transition'
      case 'roundRest':
        return 'Round Rest'
      case 'roundTransition':
        return 'Next Round'
      default:
        return 'Phase'
    }
  }

  const handleTimerAreaInteraction = () => {
    onToggleTimer?.()
  }

  const handleKeydown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      handleTimerAreaInteraction()
    }
  }

  const work = $derived(activePhase?.type === 'work' ? activePhase.metadata : null)
  const manual = $derived(Boolean(work?.goal && !work?.repCounterEnabled))
  const guide = $derived(handGuide(activePhase, phaseRemainingMs == null ? phaseRemainingSeconds : phaseRemainingMs / 1000))
  const goal = $derived(targetLabel(work))

  let currentPhaseType = $derived(isPaused
    ? 'paused'
    : activePhase?.type ?? 'idle')
</script>

<section class={['timer-display', { 'mobile-display': mobileWorkout }]} aria-label="Workout timer">
  <header class="timer-display__header">
    <span class="timer-display__phase-type">
      {#if activePhase}
        {labelForPhaseType(activePhase.type)}
      {:else}
        Timer Ready
      {/if}
    </span>
    <span class="timer-display__total">
      Remaining {formatClock(totalRemainingSeconds)}
    </span>
  </header>

  <div class={['timer-display__body', { 'with-inline': showInlineSlot, 'manual-work': manual }]}>
    <div
      class={['timer-display__current', { 'timer-display__current--work': currentPhaseType === 'work', 'timer-display__current--rest': currentPhaseType === 'rest', 'timer-display__current--transition': currentPhaseType === 'transition', 'timer-display__current--round-transition': currentPhaseType === 'roundTransition', 'timer-display__current--round-rest': currentPhaseType === 'roundRest', 'timer-display__current--prep': currentPhaseType === 'prep', 'timer-display__current--paused': currentPhaseType === 'paused', 'timer-display__current--idle': currentPhaseType === 'idle' }]}
      role="button"
      tabindex="0"
      aria-pressed={isPaused}
      aria-label={isRunning
        ? isPaused
          ? 'Timer paused. Tap to resume.'
          : 'Timer running. Tap to pause.'
        : 'Timer ready. Start from controls below.'}
      onclick={handleTimerAreaInteraction}
      onkeydown={handleKeydown}
    >
      <div class="readout">
      <p class="timer-display__time">
        {formatClock(phaseRemainingSeconds)}
      </p>
      <p class="timer-display__label">
        {#if activePhase}
          {activePhase.label}{#if work?.step && work.steps} · Step {work.step}/{work.steps}{/if}
        {:else}
          Waiting to start
        {/if}
      </p>
      {#if work}
        {#if guide}
          <div class="hand-guide" aria-live="polite">
            <strong>{guide.side} {work.style === 'pace' ? 'hand' : 'side'}</strong>
            {#if guide.switchIn}<span aria-live="off">Switch in {formatClock(guide.switchIn)}</span>{/if}
          </div>
        {/if}
        {#if goal}<div class="prescription">{goal}</div>{/if}
      {/if}
      </div>
      {#if work}
        {#if work.tasks?.length}
          <ol class="task-list" aria-label="Movement order">
            {#each work.tasks as task}
              <li><span>{task.label}</span><strong>{work.movementId ? '×' + task.plannedReps : targetLabel(task)}</strong></li>
            {/each}
          </ol>
        {/if}
        {#if work.cue && (!mobileWorkout || manual)}
          <div class="task">{work.cue}</div>
        {/if}
      {/if}
    </div>
    {#if mobileWorkout && !manual}
      <div class="mobile-stats">{@render stats?.()}</div>
    {/if}
    {#if showInlineSlot}
      <div class="inline-slot">
        {@render inline?.()}
      </div>
    {/if}
  </div>

  <div class="timer-display__bars">
    <div class="bar" aria-label="Current phase progress">
      <span style={`width: ${Math.min(Math.max(phaseProgressPercent ?? 0, 0), 100)}%`}></span>
    </div>
    <div class="bar bar--overall" aria-label="Overall workout progress">
      <span style={`width: ${Math.min(Math.max(overallProgressPercent ?? 0, 0), 100)}%`}></span>
    </div>
  </div>

  <div class="timer-display__next">
    <p class="timer-display__next-label">{activePhase ? 'Next phase' : 'First phase'}</p>
    {#if nextPhase}
      <div class="timer-display__next-meta">
        <strong>{nextPhase.label}</strong>
        {#if nextPhase.type === 'work' && targetLabel(nextPhase.metadata)}
          <span>{targetLabel(nextPhase.metadata)}</span>
        {/if}
        <span>{labelForPhaseType(nextPhase.type)} · {formatClock(nextPhase.durationSeconds)}</span>
      </div>
    {:else}
      <span class="timer-display__next-meta">No further phases</span>
    {/if}
  </div>
</section>

<style>
  .prescription, .task { text-align: center; font-variant-numeric: tabular-nums; line-height: 1.35; overflow-wrap: anywhere; }
  .prescription { font-size: clamp(.95rem, 1.8vw, 1.5rem); font-weight: 700; }
  .task { font-size: clamp(.85rem, 1.15vw, 1.1rem); max-width: 46ch; }
  .mobile-stats { min-width: 0; }
  .hand-guide {
    display: flex;
    justify-content: center;
    align-items: baseline;
    gap: .1rem .7rem;
    flex-wrap: wrap;
    font-variant-numeric: tabular-nums;
    line-height: 1.15;
  }
  .hand-guide strong { font-size: clamp(1.05rem, 5cqw, 2rem); }
  .hand-guide span { font-size: clamp(.85rem, 4cqw, 1.45rem); }
  .readout { display: contents; }
  .task-list {
    display: grid;
    width: min(100%, 30em);
    padding: 0;
    margin: .2rem 0;
    font-size: clamp(.86rem, 4cqw, 1.3rem);
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
    text-align: left;
    list-style: none;
  }
  .task-list li {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: .5em;
    padding: .18em 0;
    border-top: 1px solid color-mix(in srgb, currentColor 14%, transparent);
  }
  .task-list li:last-child { border-bottom: 1px solid color-mix(in srgb, currentColor 14%, transparent); }
  .task-list strong { text-align: right; max-width: 55%; }
  .mobile-display .manual-work .timer-display__current { grid-column: 1 / -1; }
  @media (orientation: landscape) {
    .mobile-display .manual-work .timer-display__current { grid-column: 1 / 3; }
  }

  @media (orientation: landscape) and (max-height: 500px) {
    .timer-display.mobile-display .manual-work .timer-display__current:has(.task-list) {
      display: grid;
      grid-template-columns: minmax(0, .8fr) minmax(0, 1.3fr);
      gap: .35rem;
      align-items: center;
    }
    .manual-work .timer-display__current:has(.task-list) .readout {
      display: grid;
      gap: .2rem;
    }
    .manual-work .task-list { font-size: .83rem; }
    .manual-work .task-list li { padding-block: .13rem; }
    .mobile-display .manual-work .prescription { font-size: .85rem; }
    .mobile-display .manual-work .task { grid-column: 1/-1; max-width: none; font-size: .8rem; }
    .mobile-display .manual-work .timer-display__current:has(.task-list) .task { display: none; }
  }

  .timer-display {
    display: flex;
    flex-direction: column;
    gap: .8rem;
  }

  .timer-display__header {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-size: 0.75rem;
    color: var(--color-text-muted);
  }

  .timer-display__phase-type {
    font-weight: 600;
    color: var(--accent-ink);
  }

  .timer-display__total {
    color: var(--color-text-primary);
  }

  .timer-display__current {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    justify-content: center;
    gap: .65rem;
    padding: 1.25rem;
    border-radius: var(--radius-control);
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    cursor: pointer;
    transition: background-color 180ms ease, border-color 180ms ease;
    min-width: 0;
    container-type: inline-size;
    overflow-wrap: anywhere;
  }

  .timer-display__current:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 4px;
  }

.timer-display__current:active {
  transform: scale(0.99);
}

  .timer-display__time {
    margin: 0;
    font-size: min(8.5rem, 31cqw);
    line-height: 1;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    letter-spacing: -.055em;
    color: var(--color-phase-foreground);
  }

  .timer-display__label {
    margin: 0;
    font-size: clamp(1rem, 4vw, 1.4rem);
    color: var(--color-phase-foreground);
    line-height: 1.2;
    font-weight: 500;
  }

  .timer-display__bars {
    display: flex;
    flex-direction: column;
    gap: .3rem;
  }

  .timer-display__body {
    display: grid;
    grid-template-columns: 1fr;
    gap: 0.75rem;
    align-items: stretch;
  }
  .timer-display__body.with-inline {
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    align-items: stretch;
  }
  .inline-slot {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-width: 0;
  }
  :global(.inline-content) {
    flex: 1 1 auto;
    width: 100%;
    min-width: 0;
  }
  .inline-slot :global(img),
  .inline-slot :global(.inline-content) {
    max-width: 100%;
    max-height: 80vh;
    width: 100%;
    height: auto;
    object-fit: contain;
    aspect-ratio: auto;
  }

  @media (max-width: 900px) {
    .timer-display__body.with-inline {
      grid-template-columns: 1fr;
    }
    .inline-slot {
      justify-content: stretch;
      align-items: stretch;
    }
    .inline-slot :global(video),
    .inline-slot :global(canvas),
    .inline-slot :global(img),
    .inline-slot :global(.inline-content) {
      max-height: 42vh;
    }
  }

  .bar {
    position: relative;
    height: 7px;
    border-radius: 999px;
    background: var(--color-progress-track);
    overflow: hidden;
    border: 1px solid var(--color-border-soft);
  }

  .bar span {
    display: block;
    height: 100%;
    background: var(--color-accent);
    transition: width 220ms ease-out, background-color 180ms ease;
  }

  .bar--overall span {
    background: var(--color-success);
  }

:global(.timer-panel--fullscreen) .timer-display__bars {
  gap: 0.9rem;
}

:global(.timer-panel--fullscreen) .timer-display__bars .bar {
  height: 20px !important;
  border-width: 2px;
}

:global(.timer-panel--fullscreen) .timer-display__bars .bar span {
  height: 100% !important;
}

.timer-display__next {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding: 1.25rem;
  border-radius: var(--radius-card);
  background: var(--color-surface-2);
  border: 1px solid var(--color-border);
  transition: background-color 180ms ease, border-color 180ms ease;
  min-height: 80px;
}

  @media (min-width: 901px) and (min-height: 601px) {
    .timer-display:not(.mobile-display) .timer-display__current {
      min-height: 235px;
    }
    .timer-display:not(.mobile-display) .timer-display__next {
      padding: .4rem 0;
      min-height: 0;
      flex-direction: row;
      align-items: center;
      gap: 1rem;
      background: transparent;
      border: 0;
    }
    .timer-display:not(.mobile-display) .timer-display__next-meta {
      flex: 1;
      flex-direction: row;
      align-items: baseline;
      flex-wrap: wrap;
      justify-content: space-between;
      min-height: 0;
    }
  }

  .timer-display__next-label {
    margin: 0;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-size: 0.75rem;
    color: var(--color-text-muted);
  }

  .timer-display__next-meta {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: clamp(0.85rem, 3.5vw, 0.95rem);
    color: var(--color-text-primary);
    min-height: 2.4em;
  }

  .timer-display__next-meta strong {
    font-size: clamp(0.95rem, 3.8vw, 1.05rem);
  }

  @media (max-width: 680px) {
    .timer-display__current {
      padding: 1.6rem;
      gap: 0.5rem;
    }

    .timer-display__next {
      padding: 1rem;
      gap: 0.3rem;
    }
  }

  .timer-display__current--work {
    background: var(--color-work-bg);
    border-color: var(--color-work-border);
  }

  .timer-display__current--rest {
    background: var(--color-rest-bg);
    border-color: var(--color-success);
  }

  .timer-display__current--transition,
  .timer-display__current--round-transition {
    background: var(--color-transition-bg);
    border-color: var(--color-accent-soft);
  }

  .timer-display__current--round-rest {
    background: var(--color-roundrest-bg);
    border-color: var(--color-roundrest-border);
  }

  .timer-display__current--prep {
    background: var(--color-roundtransition-bg);
    border-color: var(--color-accent-hover);
  }

  .timer-display__current--paused {
    background: var(--color-paused-bg);
    border-color: var(--color-paused-border);
  }

  .timer-display__current--idle {
    background: var(--color-surface-2);
    border-color: var(--color-border);
  }

  @media (prefers-contrast: more) {
    .timer-display__current--work {
      background: var(--color-work-bg-contrast);
      border-color: var(--color-danger);
    }

    .timer-display__current--rest {
      background: var(--color-rest-bg-contrast);
      border-color: var(--color-success-bright);
    }

    .timer-display__current--transition,
    .timer-display__current--round-transition {
      background: var(--color-prep-bg);
      border-color: var(--color-accent-muted);
    }

    .timer-display__current--round-rest {
      background: var(--color-roundrest-bg-contrast);
      border-color: var(--color-warning-strong);
    }

    .timer-display__current--prep {
      background: var(--color-roundtransition-bg);
      border-color: var(--color-accent-soft);
    }

    .timer-display__current--paused {
      background: var(--color-paused-border);
      border-color: var(--color-paused-border);
    }
  }
</style>
