<script>
  import { handGuide, targetLabel } from '../lib/workoutTargets'
  import Readout from '$lib/bigpicture/Readout.svelte'
  import { repCount, effectiveMode } from '$lib/counter/stores/session'
  import DrillList from './DrillList.svelte'

  /**
   * @typedef {Object} Props
   * @property {import('$lib/bigpicture/preferences').BoardLayout | null} [board]
   * @property {boolean} [showRibbon]
   * @property {boolean} [hideCue]
   * @property {boolean} [movementList]
   * @property {() => void} [onOverview]
   * @property {() => void} [onToggleTimer]
   * @property {any} [activePhase]
   * @property {any} [previewBlock]
   * @property {any} [afterNext]
   * @property {any} [drills]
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
    board = null,
    showRibbon = false,
    hideCue = false,
    movementList = false,
    onOverview,
    onToggleTimer,
    activePhase = null,
    previewBlock = null,
    afterNext = null,
    drills = null,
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
  const between = $derived(!!board && !work)
  const intervalLabel = $derived(!activePhase || work ? '' : activePhase.type === 'prep'
    ? activePhase.label : ['rest','roundRest'].includes(activePhase.type) ? 'Rest' : 'Transition')
  const previewSet = $derived(between && nextPhase?.type === 'work' && !activePhase.metadata.repCounterEnabled
    ? nextPhase : null)
  const manual = $derived(Boolean(drills || work?.goal && !work?.repCounterEnabled))
  const guide = $derived(handGuide(activePhase, phaseRemainingMs == null ? phaseRemainingSeconds : phaseRemainingMs / 1000))
  const goal = $derived(targetLabel(work))
  const breakFirst = $derived(afterNext?.type === 'work' && afterNext.metadata.goal &&
    ['roundRest','rest','transition','roundTransition'].includes(nextPhase?.type))

  const following = $derived(nextPhase && ['roundRest','rest','transition','roundTransition'].includes(nextPhase.type) &&
    afterNext?.type === 'work' ? afterNext : null)
  const sameSet = $derived(following && following.metadata.setLabel === work?.setLabel &&
    targetLabel(following.metadata) === goal && following.metadata.cycles > 1 &&
    following.metadata.cycle !== work?.cycle)

  let currentPhaseType = $derived(isPaused
    ? 'paused'
    : activePhase?.type ?? 'idle')
</script>

{#snippet taskList()}
  <ol class="task-list" aria-label="Movement order">
    {#each work.tasks as task}
      <li><span>{task.label}</span><strong>{work.movementId ? '×' + task.plannedReps : targetLabel(task)}</strong></li>
    {/each}
  </ol>
{/snippet}

<section class={['timer-display', { 'mobile-display': mobileWorkout, 'block-preview': previewBlock }]} aria-label="Workout timer">
  {#if !board}
  <header class="timer-display__header">
    <span class="timer-display__phase-type">
      {#if previewBlock}
        First block
      {:else if activePhase}
        {labelForPhaseType(activePhase.type)}
      {:else}
        Timer Ready
      {/if}
    </span>
    <span class="timer-display__total">
      Remaining {formatClock(totalRemainingSeconds)}
    </span>
  </header>
  {/if}

  <div class={board ? 'bp-screen' : 'regular-screen'}>
  <div class={board
    ? ['bp-grid', {between, 'with-list':drills || movementList, 'counted-list':movementList && work?.repCounterEnabled}]
    : ['timer-display__body', { 'with-inline': showInlineSlot, 'manual-work': manual, 'with-drills': drills,
      'idle-camera':activePhase && !activePhase.metadata.repCounterEnabled }]}
    data-layout={board} data-phase={activePhase?.type}>
    {#if board}
      <Readout layout={board} phase={activePhase} seconds={phaseRemainingMs / 1000}
        {intervalLabel} {previewSet}
        mode={$effectiveMode} count={$repCount}
        paused={isPaused} onToggle={handleTimerAreaInteraction} />
    {:else}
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
        {formatClock(previewBlock?.durationSeconds ?? phaseRemainingSeconds)}
      </p>
      <p class="timer-display__label">
        {#if previewBlock}
          {previewBlock.label}
        {:else if activePhase}
          {showInlineSlot && !mobileWorkout && intervalLabel ? intervalLabel : activePhase.label}
        {:else}
          Waiting to start
        {/if}
      </p>
      {#if work}
        {#if work.drills}<div class="self-paced">At your pace · Rest as needed</div>{/if}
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
          {@render taskList()}
        {/if}
        {#if work.cue && !hideCue && (!mobileWorkout || manual)}
          <div class="task">{work.cue}</div>
        {/if}
      {/if}
    </div>
    {/if}
    {#if board && movementList}
      <div class="bp-movements">
        {#if goal}<div class="prescription">{goal}</div>{/if}
        {#if work.tasks?.length}
          {@render taskList()}
        {/if}
        {#if work.cue}<div class="task">{work.cue}</div>{/if}
      </div>
    {/if}
    {#if drills}
      {#key drills[0].roundIndex}<DrillList {drills} />{/key}
    {/if}
    {#if mobileWorkout && !manual}
      <div class="mobile-stats">{@render stats?.()}</div>
    {/if}
    {#if showInlineSlot}
      <div class="inline-slot">
        {@render inline?.()}
      </div>
    {/if}
  </div>

  </div>
  {#if !showRibbon}
  <div class="timer-display__bars">
    <div class="bar" aria-label="Current phase progress">
      <span style={`width: ${Math.min(Math.max(phaseProgressPercent ?? 0, 0), 100)}%`}></span>
    </div>
    <div class="bar bar--overall" aria-label="Overall workout progress">
      <span style={`width: ${Math.min(Math.max(overallProgressPercent ?? 0, 0), 100)}%`}></span>
    </div>
  </div>

  {/if}

  {#if board}
    <div class={['bp-next', { 'break-preview':between }]}>
      <div class="bp-next-info">
      {#if nextPhase}
        <small>Next</small>
        <strong>{nextPhase.type === 'work' ? nextPhase.label : ['rest','roundRest'].includes(nextPhase.type) ? 'Rest' : 'Transition'} &nbsp;{formatClock(nextPhase.durationSeconds)}</strong>
        {#if following}
          <i class="ri-arrow-right-line" aria-hidden="true"></i>
          {#if sameSet}
            <span>Round {following.metadata.cycle} of {following.metadata.cycles}</span>
          {:else}
            <span>{following.label}</span>
            {#if targetLabel(following.metadata)}<span>{targetLabel(following.metadata)}</span>{/if}
          {/if}
        {:else if nextPhase.type === 'work' && !previewSet && targetLabel(nextPhase.metadata)}
          <span>{targetLabel(nextPhase.metadata)}</span>
        {/if}
      {:else}
        <strong>Final interval</strong>
      {/if}
      </div>
      <button type="button" class="ghost" onclick={onOverview} aria-haspopup="dialog"><i class="ri-list-check-2" aria-hidden="true"></i> Workout timeline</button>
    </div>
  {:else if previewBlock}
    {#if nextPhase?.type === 'prep'}
      <div class="countdown-note">{formatClock(nextPhase.durationSeconds)} countdown before {previewBlock.label.toLowerCase()}</div>
    {/if}
  {:else}
  <div class="timer-display__next">
    <p class="timer-display__next-label">{activePhase ? 'Next phase' : 'First phase'}</p>
    {#if breakFirst}
      <div class="timer-display__next-meta">
        <strong>{['rest','roundRest'].includes(nextPhase.type) ? 'Rest' : 'Transition'} · {formatClock(nextPhase.durationSeconds)}</strong>
        <span>Then {afterNext.label}</span>
        {#if targetLabel(afterNext.metadata)}<span>{targetLabel(afterNext.metadata)}</span>{/if}
      </div>
    {:else if nextPhase}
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
  {/if}
</section>

<style>
  .timer-display { --next-height:clamp(48px,7.4dvh,90px); }
  .regular-screen { display:contents; }
  .bp-next {
    display:flex;align-items:center;gap: .8em;height:var(--next-height);
    border-top:1px solid var(--color-border);font-size:clamp(1rem,min(1.77vw,3dvh),2.1rem);letter-spacing:-.02em;
    color:var(--color-text-secondary);overflow-wrap:anywhere;line-height:1.15;
  }
  .bp-next-info {
    display:flex;flex-wrap:wrap;align-items:baseline;gap:0 .8em;min-width:0;
    max-height:100%;overflow:auto;scrollbar-width:thin;
  }
  .bp-next button { flex-shrink:0; }
  .bp-movements { display:grid;align-content:safe center;gap:.7em;overflow:auto; }
  .bp-next small { text-transform:uppercase;letter-spacing:.08em;font-size:.68em;color:var(--color-text-muted); }
  .bp-next strong { color:var(--color-text-primary);font-weight:655; }
  .bp-next button { margin-left:auto;border:0;padding:.48em .5em;background:none;cursor:pointer;border-radius:var(--radius-control);gap:.5em;display:inline-flex;align-items:center;font-size:.75em;color:var(--color-text-secondary); }
  .bp-next button:hover { background:var(--color-surface-2); }
  .block-preview .timer-display__bars { display:none; }
  .countdown-note { color:var(--color-text-secondary); font-size:.95rem; }
  .self-paced { font-size:clamp(1rem, 1.65vw, 2rem); line-height:1.2; }
  .timer-display .timer-display__body.with-drills {
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    gap:clamp(.65rem,1.5vw,2rem);
  }
  .timer-display .with-drills .inline-slot { display:none; }
  .timer-display .with-drills .timer-display__current { grid-column:auto; }
  @media (max-width:760px) and (orientation:portrait), (max-width:600px) {
    .timer-display .timer-display__body.with-drills { grid-template-columns:minmax(0,1fr); gap:.3rem; }
    .timer-display .with-drills .timer-display__current { flex-flow:row wrap; gap:.3rem .9rem; }
    .timer-display .with-drills .timer-display__time { font-size:3.5rem; }
    .timer-display .with-drills .timer-display__label { font-size:1.3rem; }
    .self-paced { width:100%; font-size:.9rem; }
  }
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
