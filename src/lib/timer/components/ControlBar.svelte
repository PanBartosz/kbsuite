<script>

  /**
   * @typedef {Object} Props
   * @property {() => void} [onStart]
   * @property {() => void} [onPause]
   * @property {() => void} [onResume]
   * @property {() => void} [onStop]
   * @property {() => void} [onSkip]
   * @property {boolean} [isRunning]
   * @property {boolean} [isPaused]
   * @property {boolean} [canStart]
   * @property {boolean} [canSkip]
   * @property {boolean} [skipBlock]
   * @property {boolean} [compact]
   */

  /** @type {Props} */
  let {
    onStart, onPause, onResume, onStop, onSkip,
    isRunning = false,
    isPaused = false,
    canStart = true,
    canSkip = false,
    skipBlock = false,
    compact = false
  } = $props();

</script>

<nav class={['control-bar', { compact }]} aria-label="Timer controls">
  {#if compact}
    <button class="control-bar__button control-bar__button--primary" type="button"
      disabled={!isRunning && !isPaused && !canStart}
      onclick={isPaused ? onResume : isRunning ? onPause : onStart}>
      <i aria-hidden="true" class={isRunning && !isPaused ? "ri-pause-fill" : "ri-play-fill"}></i>
      {isPaused ? 'Resume' : isRunning ? 'Pause' : 'Start'}
    </button>
  {:else}
  <button
    class="control-bar__button control-bar__button--primary"
    type="button"
    onclick={onStart}
    disabled={!canStart || isRunning}
  >
    <i class="ri-play-fill" aria-hidden="true"></i> Start
  </button>

  <button
    class="control-bar__button control-bar__button--secondary"
    type="button"
    onclick={isPaused ? onResume : onPause}
    disabled={!isRunning && !isPaused}
  >
    <i aria-hidden="true" class={isPaused ? "ri-play-fill" : "ri-pause-fill"}></i>
    {#if isPaused}
      Resume
    {:else}
      Pause
    {/if}
  </button>

  {/if}

  <button
    class="control-bar__button control-bar__button--ghost"
    type="button"
    onclick={onStop}
    disabled={!isRunning && !isPaused}
  >
    <i class="ri-stop-fill" aria-hidden="true"></i> Stop
  </button>

  <button
    class="control-bar__button control-bar__button--ghost"
    type="button"
    onclick={onSkip}
    disabled={!canSkip}
  >
    <i class="ri-skip-forward-fill" aria-hidden="true"></i> {skipBlock ? 'Skip block' : 'Skip'}
  </button>
</nav>

<style>
  .control-bar.compact {
    position: sticky;
    bottom: 0;
    z-index: 10;
    grid-template-columns: 1.4fr 1fr 1fr;
    padding: 0.5rem 0.5rem max(0.5rem, env(safe-area-inset-bottom));
    background: var(--color-surface-1);
    gap: 0.5rem;
  }
  .control-bar.compact { container-type: inline-size; }
  @container (max-width: 23rem) {
    .control-bar.compact .control-bar__button i { display: none; }
  }
  .control-bar.compact .control-bar__button { min-width: 0; overflow-wrap: anywhere; min-height: 48px; font-size: 1rem; padding: 0.5rem; }

  .control-bar {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: .55rem;
    box-sizing: border-box;
  }

  @media (min-width: 768px) {
    .control-bar {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  .control-bar__button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: .35rem;
    min-height: 48px;
    border-radius: var(--radius-control);
    padding: .65rem;
    font-weight: 600;
    font-size: 0.92rem;
    cursor: pointer;
    border: 1px solid transparent;
    transition: background-color 160ms ease, border-color 160ms ease, color 160ms ease,
      transform 100ms ease, box-shadow 160ms ease;
  }

  .control-bar__button i { font-size: 1.25em; line-height: 1; }
  .control-bar__button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .control-bar__button--primary {
    background: var(--color-accent);
    color: var(--color-on-accent);
  }

  .control-bar__button--primary:not(:disabled):hover {
    background: var(--color-accent-hover);
    color: var(--color-on-accent-hover);
  }

  .control-bar__button--secondary {
    background: color-mix(in srgb, var(--color-surface-3) 85%, transparent);
    border-color: var(--color-border);
    color: var(--color-text-primary);
  }

  .control-bar__button--secondary:not(:disabled):hover {
    border-color: var(--color-border-hover);
  }

  .control-bar__button--ghost {
    background: var(--color-surface-1);
    border-color: var(--color-border);
    color: var(--color-text-secondary);
  }

  .control-bar__button--ghost:not(:disabled):hover {
    border-color: var(--color-border-hover);
    color: var(--color-text-primary);
  }

  .control-bar__button:not(:disabled):active {
    box-shadow: none;
  }

  @media (max-width: 680px) {
    .control-bar {
      padding: 0;
      gap: 0.55rem;
      border-radius: var(--radius-card);
    }

    .control-bar__button {
      padding: 0.6rem 0.85rem;
      font-size: 0.82rem;
      border-radius: var(--radius-control);
    }
  }
</style>
