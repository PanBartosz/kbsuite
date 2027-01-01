<script lang="ts">
  import PoseSession from '$lib/counter/components/PoseSession.svelte'
  import { runState, type ExerciseId, type PoseStats } from '$lib/counter/stores/session'
  import '$lib/counter/app.css'
  import { repCount, poseStats, exercise } from '$lib/counter/stores/session'
  let sessionRef: any = $state()
  interface Props {
    onState?: (value: { runState: 'idle' | 'running' | 'paused'; reps: number; poseStats: PoseStats; exercise: ExerciseId }) => void
    showTips?: boolean;
    showControls?: boolean;
    hideHeader?: boolean;
  }

  let {
    onState,
    showTips = true, showControls = true, hideHeader = false
  }: Props = $props();

  $effect(() => {
    onState?.({
      runState: $runState,
      reps: $repCount,
      poseStats: $poseStats,
      exercise: $exercise
    })
  })

  export function start() {
    sessionRef?.startSession?.()
  }
  export function pause() {
    sessionRef?.pauseSession?.()
  }
  export function stop() {
    sessionRef?.stopSession?.()
  }
</script>

<main class="page counter-app">
  <section class="panel" id="live-session">
    {#if !hideHeader}
      <div class="panel-head">
        <div>
          <h2>Rep counter</h2>
        </div>
        <p class="hint">Keep your full body in view.</p>
      </div>
    {/if}
    <PoseSession bind:this={sessionRef} showControls={showControls} />
  </section>

  {#if showTips}
    <details class="panel tips">
      <summary><span class="eyebrow">Tips</span><strong>Get more reliable counts</strong></summary>
      <div class="tips-body">
        <ul>
          <li>Face the camera in steady light. Keep your full body in frame.</li>
          <li>Swing counts hip hinges. Lockout counts overhead lockouts, including snatches.</li>
          <li>Hold a T-pose for a second to reset. Hinge with hands low for Swing or hold overhead for Lockout.</li>
          <li>Enable low-FPS mode on mobile if tracking lags.</li>
        </ul>
      </div>
    </details>
  {/if}
</main>
