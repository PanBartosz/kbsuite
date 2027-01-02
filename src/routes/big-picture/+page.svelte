<script lang="ts">
  import { tick } from 'svelte'
  import TimerApp from '$lib/timer/TimerApp.svelte'
  import CounterWidget from '$lib/counter/CounterWidget.svelte'
  import HudRepBadge from '$lib/counter/components/HudRepBadge.svelte'
  import HudRpmBadge from '$lib/counter/components/HudRpmBadge.svelte'
  import HudModeBadge from '$lib/counter/components/HudModeBadge.svelte'
  import { page } from '$app/state'

  let counterRef: any
  const workoutId = $derived(page.url.searchParams.get('workout') ?? '')
  const plannedId = $derived(page.url.searchParams.get('planned') ?? '')

  const applyRepCounterDirectives = (phase: any) => {
    const metadata = phase?.metadata ?? {}
    const mode = metadata.repCounterMode ?? 'disabled'
    const enabled = metadata.repCounterEnabled === true
    const gesturesAllowed = enabled && metadata.enableModeChanging !== false

    counterRef?.setGesturesEnabled?.(gesturesAllowed)
    counterRef?.setCountingEnabled?.(enabled)

    if (mode === 'swing' || mode === 'lockout' || mode === 'disabled') {
      counterRef?.setMode?.(mode, { silent: true })
    }
  }

  const handleRestore = async ({ phase, reps, paused }: { phase: any; reps: number; paused: boolean }) => {
    applyRepCounterDirectives(phase)
    await tick()
    counterRef?.restore?.(reps, paused)
  }
  const handleStart = () => counterRef?.start?.()
  const handlePause = () => counterRef?.pause?.()
  const handleResume = () => counterRef?.resume?.()
  const handleStop = () => counterRef?.stop?.()
  const handlePhaseChange = ({ phase }: { phase: any }) => {
    counterRef?.reset?.()
    applyRepCounterDirectives(phase)
  }
</script>

<div class="big-shell">
  <TimerApp
    hideHeader={false}
    hideControlBar={false}
    showInlineSlot={true}
    initialWorkoutId={workoutId}
    initialPlannedId={plannedId} initialWodId={page.url.searchParams.get('wod') ?? ''}
    onRestore={handleRestore}
    onStart={handleStart}
    onPause={handlePause}
    onResume={handleResume}
    onStop={handleStop}
    onPhaseChange={handlePhaseChange}
  >
    {#snippet hudRight()}
      <div class="hud-right">
        <div class="hud-stats-row">
          <HudRepBadge />
          <HudRpmBadge />
        </div>
        <HudModeBadge />
      </div>
    {/snippet}
    {#snippet inline(cameraHidden)}
      <div class="side-counter">
        <CounterWidget bind:this={counterRef} {cameraHidden} />
      </div>
    {/snippet}
  </TimerApp>
</div>

<style>
  :global(main.page:has(> .big-shell)) {
    width: 100%;
    max-width: none;
    padding: clamp(.5rem, 1.15vw, 2rem);
  }
  .big-shell {
    width: 100%;
    min-width: 0;
    margin: 0 auto;
  }
  :global(.big-shell .page) {
    max-width: none;
    width: 100%;
    margin: 0 auto;
    padding: .25rem 0 1.5rem;
  }
  @media (min-width:901px) {
    :global(.big-shell .page:has(.flow-choice) .page__header > div) {
      display:flex;
      align-items:baseline;
      flex-wrap:wrap;
      gap:.2rem 1rem;
    }
    :global(.big-shell .page:has(.flow-choice) .page__header p) { margin:0; max-width:none; }
    :global(.big-picture:has(.flow-choice):not(.timer-panel--fullscreen)) {
      padding: .8rem;
      gap:.55rem;
      :global(.timer-display), :global(.timer-card) { gap:.45rem; }
      :global(.drill-list) { font-size:clamp(1rem, min(1.4vw, 20dvh / var(--rows)), 2rem); max-height:42dvh; }
    }
  }
  /* In the normal laptop window the browser chrome and site navigation
     already take up height. Size the readout against both available axes. */
  :global(.big-picture.in-session:not(.mobile-workout,.timer-panel--fullscreen)) {
    padding: clamp(.7rem, 1.4dvh, 1.5rem);
    gap: clamp(.4rem, 1dvh, 1rem);
    --readout-gap: clamp(.35rem, 1.05dvh, .95rem);
    --line-size: clamp(1.45rem, min(5.15cqw, 4.8dvh), 4.1rem);

    :global(.timer-display), :global(.timer-card) { gap: var(--readout-gap); }
    :global(.timer-display__header), :global(.timer-display__next-label) {
      font-size: clamp(.85rem, 1.1vw, 1.35rem);
    }
    :global(.timer-display__body) { min-height: 0; }
    :global(.timer-display__current) {
      padding: clamp(.65rem, 1.6dvh, 1.6rem) clamp(.6rem, 1vw, 1.5rem);
      gap: var(--readout-gap);
    }
    :global(.timer-display__time) { font-size: min(29cqw, 20dvh); }
    :global(.timer-display__label) { font-size: var(--line-size); font-weight: 650; text-wrap: balance; }
    :global(.with-drills .timer-display__label) { font-size: clamp(1.6rem,min(8cqw,5dvh),4rem); }
    :global(.hand-guide) { gap: .12em 1.3em; }
    :global(.hand-guide strong) { font-size: clamp(1.65rem, min(6cqw, 5.2dvh), 4.5rem); }
    :global(.hand-guide span), :global(.prescription) { font-size: var(--line-size); line-height: 1.15; }
    :global(.task), :global(.task-list) {
      font-size: clamp(1.15rem, min(3.75cqw, 3.25dvh), 2.85rem);
      text-wrap: balance;
      line-height: 1.24;
    }
    :global(.task) { max-width: 100%; }
    :global(.task-list) { max-height: 32dvh; overflow-y: auto; }
    :global(.rep-badge .rep-number) { font-size: clamp(4rem, min(21cqw, 13dvh), 11rem); }
    :global(.rep-label), :global(.camera-status), :global(.control-bar__button) {
      font-size: clamp(1rem, 1.35vw, 1.6rem);
    }
    :global(.timer-display__next-meta) { font-size: clamp(1.1rem, 1.65vw, 2.3rem); gap: .15em .7em; line-height: 1.22; }
    :global(.timer-display__next-meta strong) { font-size: 1.12em; }
    :global(.regular-screen .inline-slot :is(.inline-content,.side-counter,.widget,.session,.video-panel)) {
      height:100%;width:100%;min-height:0;max-height:none;min-width:0;
    }
    :global(.inline-slot .session) { position:relative;grid-template-rows:minmax(0,1fr); }
    /* A retry and an error message already appear inside the camera frame. */
    :global(.inline-slot .session > .error) { display:none; }
    :global(.inline-slot .session > .feedback) {
      position:absolute;bottom:.6rem;left:.6rem;right:.6rem;
      padding:.35rem;background:var(--color-surface-1);text-align:center;
    }
    :global(.regular-screen .timer-display__body.idle-camera :is(.rep-badge,.mode-badge)) { display:none; }
  }
  :global(.big-picture.in-session:not(.mobile-workout,.timer-panel--overlay)) {
    :global(.timer-panel__status-group) {
      display:grid;grid-template-columns:11em 8em auto;gap:.45em;
      font-size:clamp(.87rem,1.18vw,1.45rem);font-variant-numeric:tabular-nums;
    }
    :global(.timer-panel__status-pill) { justify-content:flex-start; }
    :global(.timer-panel__phase) { white-space:nowrap; }
    :global(.session-time) { padding-left:.65em;white-space:nowrap; }
  }
  :global(.big-picture.in-session:not(.mobile-workout,.with-board,.timer-panel--fullscreen)) {
    --classic-height:max(260px,min(60dvh,86dvh - 230px));
    :global(.timer-display__body) {
      height:var(--classic-height);grid-template-rows:minmax(0,1fr);gap:.75rem;
      grid-template-columns:minmax(0,3fr) minmax(0,2fr);
    }
    :global(.timer-display__body.with-drills .inline-slot) { display:flex;visibility:hidden;grid-area:1/2; }
    :global(.timer-display__body.with-drills .drill-list) { grid-area:1/2; }
    :global(.timer-display__current) {
      min-height:0;justify-content:flex-start;overflow-y:auto;scrollbar-width:thin;
      scrollbar-gutter:stable both-edges;gap:.66dvh;
    }
    :global(.timer-display__time) { width:100%;text-align:center; }
    :global(.timer-display__next) { height:clamp(44px,7dvh,88px);overflow-y:auto; }
    :global(.timer-display__next-meta) { align-self:safe center; }
    :global(.drill-list) {
      max-height:100%;font-size:clamp(1rem,min(1.46vw,23dvh / var(--rows)),2.3rem);
    }
    :global(.drill-list :is(summary,li>div)) { padding-block:.22em; }
  }
  /* Fit the status, optional ribbon and controls around a single resizable
     readout. Use the same dimensions for every layout in windowed mode. */
  :global(.big-picture.in-session.with-board:not(.mobile-workout)) {
    display:flex;
    flex-direction:column;
    max-width:none;
    padding:0 clamp(0px,.66vw,1.15rem);
    gap:clamp(.4rem,1.25dvh,1.5rem);
    background:var(--color-bg);
    border:0;
    border-radius:0;
    :global(.timer-panel__status), :global(.timer-display), :global(.control-bar) {width:100%;max-width:none;margin:0;}
    :global(.timer-display), :global(.timer-card) {gap:0}
    :global(.timer-panel__status) { gap:.4rem; }
    :global(.timer-panel__status-pill) {font-size:clamp(.9rem,1.25vw,1.4rem);text-transform:uppercase;letter-spacing:.07em;color:var(--accent-ink);}
    :global(.timer-panel__phase), :global(.session-time) {font-size:clamp(.87rem,1.18vw,1.45rem);}
    :global(.status-actions .ghost) { background:none;border-color:transparent; }
    :global(.status-actions .ghost:hover) {border-color:var(--color-border);}
    :global(.control-bar.compact) {
      position:static;grid-template-columns:1.5fr 1fr 1fr;padding:0;gap:.8vw;background:transparent;
    }
    :global(.control-bar.compact button) { font-size:clamp(1rem,1.4vw,1.65rem);min-height:clamp(46px,6.6dvh,85px); }
    :global(.control-bar__button--primary:not(:hover)) {
      background:var(--color-surface-3);color:var(--color-text-primary);border-color:var(--color-border-hover);
    }
    :global(.timer-display__bars) {margin:1dvh 0 0;max-width:none;}
  }
  :global(.big-picture.in-session.with-board.has-ribbon:not(.mobile-workout)) {
    --bp-height:max(250px,min(83dvh - 190px,73dvh - 102px));
  }
  :global(.big-picture.in-session.with-board:not(.has-ribbon)) {
    --bp-height:max(250px,min(84dvh - 165px,74dvh - 77px));
  }
  :global(.big-picture.in-session.timer-panel--fullscreen.with-board:not(.mobile-workout)) {
    width:100%;padding:1.6dvh 1.8vw;overflow:auto;
    --bp-height:max(240px,min(80dvh - 95px,74dvh - 47px));
  }
  :global(.big-picture.in-session.has-ribbon:not(.with-board,.mobile-workout,.timer-panel--fullscreen)) {
    --classic-height:max(240px,min(56dvh,82dvh - 221px));
  }
  @media (max-height:680px) {
    :global(.big-picture.in-session:not(.mobile-workout,.with-board,.timer-panel--fullscreen)) {
      :global(.timer-display__current) { padding-block:.7dvh;gap:.4dvh; }
      :global(.timer-display__time) { font-size: min(29cqw,17.5dvh); }
      :global(.drill-list :is(summary,li>div)) { padding-block:.15em; }
    }
  }
  .side-counter :global(.panel.tips) {
    display: none;
  }
  .side-counter :global(.controls),
  .side-counter :global(.mobile-bar) {
    display: none;
  }
  .side-counter :global(.session) {
    grid-template-columns: 1fr;
  }

  .hud-right {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .hud-stats-row {
    display: flex;
    gap: 0.75rem;
  }

  .hud-stats-row :global(.rep-badge),
  .hud-stats-row :global(.rpm-badge) {
    flex: 1;
    min-width: 0;
  }
  @media (max-width: 900px), (max-height: 600px) and (max-width: 1200px) {
    .big-shell { padding: 0; }
    :global(main.page:has(> .big-shell)) { padding: 0.25rem; }
    :global(.big-shell .page) { padding: 0.25rem; }
  }
</style>
