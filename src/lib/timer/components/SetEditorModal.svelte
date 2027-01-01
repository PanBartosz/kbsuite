<script>
  import { modal } from '$lib/actions/modal'

  /**
   * @typedef {Object} Props
   * @property {() => void} [onClose]
   * @property {(value: import("../lib/editorTypes").SetEdit) => void} [onSave]
   * @property {boolean} [open]
   * @property {any} [set]
   * @property {number} [setIndex]
   * @property {number} [roundIndex]
   */

  /** @type {Props} */
  let {
    onClose, onSave,
    open = false,
    set = null,
    setIndex = 0,
    roundIndex = 0
  } = $props();

  let labelInput = $state('')
  let workSecondsInput = $state(0)
  let restSecondsInput = $state(0)
  let transitionSecondsInput = $state(0)
  let repetitionsInput = $state(1)
  let targetRpmInput = $state('')
  let lastSetKey = $state(null)

  $effect(() => {
    if (open) {
      const key = `${roundIndex}-${set?.id ?? setIndex}`
      if (key !== lastSetKey) {
        labelInput = set?.label ?? `Set ${setIndex + 1}`
        workSecondsInput = set?.workSeconds ?? 0
        restSecondsInput = set?.restSeconds ?? 0
        transitionSecondsInput = set?.transitionSeconds ?? 0
        repetitionsInput = set?.repetitions ?? 1
        targetRpmInput = set?.targetRpm ?? ''
        lastSetKey = key
      }
    } else if (lastSetKey !== null) {
      lastSetKey = null
    }
  })

  const close = () => {
    onClose?.()
  }

  const toSeconds = (value) => {
    const numeric = Number(value)
    return Number.isFinite(numeric) && numeric >= 0 ? numeric : 0
  }

  const toReps = (value) => {
    const numeric = Number(value)
    if (!Number.isFinite(numeric) || numeric <= 0) return 1
    return Math.max(1, Math.round(numeric))
  }

  const toRpm = (value) => {
    if (value === '' || value === null || value === undefined) return null
    const numeric = Number(value)
    if (!Number.isFinite(numeric) || numeric <= 0) return null
    return Math.max(numeric, 0)
  }

  const handleSubmit = (event) => {
    event?.preventDefault()
    onSave?.({
      roundIndex,
      setIndex,
      values: {
        label: labelInput?.trim() || `Set ${setIndex + 1}`,
        workSeconds: toSeconds(workSecondsInput),
        restSeconds: toSeconds(restSecondsInput),
        transitionSeconds: toSeconds(transitionSecondsInput),
        repetitions: toReps(repetitionsInput),
        targetRpm: toRpm(targetRpmInput)
      }
    })
  }

  const handleBackdropClick = (event) => {
    if (event.target === event.currentTarget) {
      close()
    }
  }
</script>

{#if open}
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label="Edit set"
    tabindex="-1"
    {@attach modal(() => ({ onClose: close }))}
    onclick={handleBackdropClick}
    onkeydown={(event) => {
      if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault()
        close()
      }
    }}
  >
    <section class="modal" role="document">
      <header class="modal__header">
        <div>
          <p class="modal__eyebrow">Round {roundIndex + 1} · Set {setIndex + 1}</p>
          <h2>Edit set</h2>
        </div>
        <button type="button" class="modal__close" onclick={close} aria-label="Close">×</button>
      </header>
      <div class="modal__content">
        <form class="form" onsubmit={(event) => { event.preventDefault(); handleSubmit() }}>
          <label>
            <span>Set name</span>
            <input type="text" placeholder="Set label" bind:value={labelInput} />
          </label>
          <div class="form__grid">
            <label>
              <span>Work (sec)</span>
              <input
                type="number"
                min="0"
                step="1"
                inputmode="numeric"
                bind:value={workSecondsInput}
              />
            </label>
            <label>
              <span>Rest between reps (sec)</span>
              <input
                type="number"
                min="0"
                step="1"
                inputmode="numeric"
                bind:value={restSecondsInput}
              />
            </label>
          </div>
          <div class="form__grid">
            <label>
              <span>Repetitions</span>
              <input
                type="number"
                min="1"
                step="1"
                inputmode="numeric"
                bind:value={repetitionsInput}
              />
            </label>
            <label>
              <span>Transition before next set (sec)</span>
              <input
                type="number"
                min="0"
                step="1"
                inputmode="numeric"
                bind:value={transitionSecondsInput}
              />
            </label>
          </div>
          <label>
            <span>Target RPM (optional)</span>
            <input
              type="number"
              min="0"
              step="1"
              inputmode="numeric"
              placeholder="Leave blank to remove"
              bind:value={targetRpmInput}
            />
          </label>
          <div class="modal__actions">
            <button class="secondary" type="button" onclick={close}>Cancel</button>
            <button class="primary" type="submit">Save set</button>
          </div>
        </form>
      </div>
    </section>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in srgb, var(--color-bg) 35%, rgba(0, 0, 0, 0.6));
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1.5rem;
    z-index: 1200;
  }

  .modal {
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    max-width: min(640px, 100%);
    width: 100%;
    display: flex;
    flex-direction: column;
    color: var(--color-text-primary);
  }

  .modal__header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 1.25rem 1.5rem 1rem;
  }

  .modal__eyebrow {
    margin: 0 0 0.2rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--color-text-muted);
    font-size: 0.8rem;
  }

  .modal__header h2 {
    margin: 0;
    font-size: 1.25rem;
  }

  .modal__close {
    border: none;
    background: transparent;
    color: var(--color-text-muted);
    font-size: 1.6rem;
    cursor: pointer;
    line-height: 1;
  }

  .modal__close:hover {
    color: var(--color-text-primary);
  }

  .modal__content {
    padding: 0 1.5rem 1.5rem;
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  label {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    font-size: 0.9rem;
    color: var(--color-text-muted);
  }

  label span {
    text-transform: uppercase;
    letter-spacing: 0.06em;
    font-size: 0.75rem;
  }

  input {
    border-radius: var(--radius-control);
    border: 1px solid var(--color-border);
    background: var(--color-surface-1);
    color: var(--color-text-primary);
    padding: 0.65rem 0.85rem;
    font-size: 1rem;
  }

  input:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--color-accent) 45%, transparent);
    outline-offset: 2px;
  }

  .form__grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 0.9rem;
  }

  .modal__actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.75rem;
    margin-top: 0.25rem;
  }

  .modal button.primary {
    background: var(--color-accent);
    border: 1px solid var(--color-accent);
    border-radius: var(--radius-card);
    color: var(--color-surface-deeper);
    font-weight: 600;
    padding: 0.7rem 1.4rem;
    cursor: pointer;
    transition: background-color 120ms ease, border-color 120ms ease;
  }

  .modal button.primary:hover {
    background: var(--color-accent-hover);
    border-color: var(--color-accent-hover);
  }

  .modal button.primary:active {
    background: var(--color-accent-active);
    border-color: var(--color-accent-active);
  }

  .modal button.secondary {
    background: var(--color-surface-1);
    color: var(--color-text-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    font-weight: 600;
    padding: 0.7rem 1.5rem;
    cursor: pointer;
    transition: border-color 120ms ease, color 120ms ease;
  }

  .modal button.secondary:hover {
    border-color: var(--color-border-hover);
    color: var(--color-text-inverse);
  }
</style>
