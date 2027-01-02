<script lang="ts">
  import { onDestroy } from 'svelte'
  import PoseSession from '$lib/counter/components/PoseSession.svelte'
  import { repCount } from '$lib/counter/stores/session'
  import { setLatestRepCount } from '$lib/stats/summaryStore'

  let { cameraHidden = false }: { cameraHidden?: boolean } = $props()
  let sessionRef: any = $state()

  const unsubscribe = repCount.subscribe((value) => setLatestRepCount(value))

  onDestroy(() => {
    unsubscribe?.()
  })

  export function restore(count: number, paused: boolean) {
    sessionRef?.restoreSession?.(count, paused)
  }
  export function start() {
    sessionRef?.startSession?.()
  }
  export function pause() {
    sessionRef?.pauseSession?.()
  }
  export function resume() {
    sessionRef?.resumeSession?.()
  }
  export function stop() {
    sessionRef?.stopSession?.()
  }
  export function reset() {
    sessionRef?.resetReps?.()
  }
  export function setMode(mode: 'swing' | 'lockout' | 'disabled', options?: { silent?: boolean }) {
    sessionRef?.setModeFromHost?.(mode, options)
  }
  export function setGesturesEnabled(enabled: boolean) {
    sessionRef?.setGesturesEnabled?.(enabled)
  }
  export function setCountingEnabled(enabled: boolean) {
    sessionRef?.setCountingEnabled?.(enabled)
  }
</script>

<div class="widget">
  <PoseSession bind:this={sessionRef} showControls={false} showStats={false} {cameraHidden} />
</div>

<style>
  .widget :global(.controls),
  .widget :global(.mobile-bar),
  .widget :global(.panel.tips) {
    display: none !important;
  }
  .widget :global(.session) {
    grid-template-columns: 1fr;
  }
  .widget :global(.video-panel) {
    border: 1px solid var(--color-border);
  }
</style>
