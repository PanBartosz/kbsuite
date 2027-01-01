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
    {#snippet inline()}
      <div class="side-counter">
        <CounterWidget bind:this={counterRef} />
      </div>
    {/snippet}
  </TimerApp>
</div>

<style>
  .big-shell {
    width: 100%;
    min-width: 0;
    max-width: 1200px;
    margin: 0 auto;
  }
  :global(.big-shell .page) {
    max-width: 1200px;
    width: 100%;
    margin: 0 auto;
    padding: .25rem 0 1.5rem;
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
