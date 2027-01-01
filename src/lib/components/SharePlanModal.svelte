<script lang="ts">
  import { withoutLoads } from '$lib/timer/lib/workoutLoads'
  import { modal } from '$lib/actions/modal'

  interface Props {
    onClose?: () => void
    onShared?: (value: { invite: unknown; pendingCount?: number }) => void
    open?: boolean;
    title?: string;
    defaultDate?: string;
    plannedId?: string;
    omitLoadsByDefault?: boolean;
  }

  let {
    onClose, onShared,
    open = false,
    title = 'Share planned workout',
    defaultDate = '',
    omitLoadsByDefault = false,
    plannedId = ''
  }: Props = $props();

  let recipient = $state('')
  let message = $state('')
  let date = $state('')
  let status = $state('')
  let error = $state('')
  let loading = $state(false)
  let guest = $state<boolean | undefined>()
  $effect(() => {
    if (!open) return
    guest = undefined
    const active = new AbortController()
    fetch('/api/session', { signal: active.signal, cache:'no-store' }).then(async res => {
      if (!res.ok) throw new Error()
      const current = await res.json()
      if (!active.signal.aborted) guest = !!current.isAnonymous
    }).catch(() => {
      if (!active.signal.aborted) error = 'Could not verify the current account. Reopen this dialog to try again.'
    })
    return () => active.abort()
  })
  async function saveGuestCopy() {
    loading = true
    error = ''
    try {
      const response = await fetch('/api/planned-workouts/' + encodeURIComponent(plannedId), {cache:'no-store'})
      if (!response.ok) throw new Error()
      const plan = (await response.json()).item
      const {download} = await import('$lib/wod/client')
      download(withoutLoads(plan.yaml_source).source, 'workout-without-weights.yaml')
    } catch { error = 'Could not download that plan. Save the YAML from the planner instead.' }
    finally { loading = false }
  }
  let omitLoads = $state(false)
  $effect(() => {
    if (open) omitLoads = omitLoadsByDefault
  })

  $effect(() => {
    date = date || defaultDate
  })

  const close = () => {
    status = ''
    error = ''
    recipient = ''
    message = ''
    date = defaultDate
    onClose?.()
  }

  const submit = async () => {
    if (!plannedId) {
      error = 'Missing plan id'
      return
    }
    if (!recipient.trim()) {
      error = 'Add a recipient username.'
      return
    }
    loading = true
    status = ''
    error = ''
    try {
      const plannedFor = date ? new Date(date + 'T12:00:00').getTime() : null
      const res = await fetch(`/api/planned-workouts/${plannedId}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipientUsername: recipient.trim(), message, plannedFor, omitLoads })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data?.error ?? 'Share failed')
      }
      status = 'Shared!'
      onShared?.({ invite: data?.invite ?? null, pendingCount: data?.pendingCount })
      setTimeout(() => close(), 500)
    } catch (err) {
      error = (err as any)?.message ?? 'Share failed'
    } finally {
      loading = false
    }
  }
</script>

{#if open}
  <div
    class="modal-backdrop"
    role="button"
    tabindex="0"
    aria-label="Close modal"
    onclick={close}
    onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && close()}
  ></div>
  <div class="share-modal" role="dialog" aria-modal="true" aria-label="Share planned workout" {@attach modal(() => ({ onClose: close }))}>
    <header>
      <div>
        <p class="eyebrow">Share</p>
        <h3>{title}</h3>
      </div>
      <button class="ghost" onclick={close} aria-label="Close">✕</button>
    </header>
    {#if guest === true}
      <p>This workout is saved in your guest planner. Register and choose to keep your guest workouts to share it here.</p>
      <a class="register" href={'/auth?guestPlan=' + encodeURIComponent(plannedId)}>Register to share</a>
      <p class="muted small">Already have an account? Keep a YAML copy before switching. The download removes weight fields. Review the free text before sharing.</p>
      <button onclick={saveGuestCopy} disabled={loading}>Download YAML without weights</button>
    {:else if guest === undefined}
      {#if !error}<p role="status">Checking your account…</p>{/if}
    {:else}
    <div class="form">
      <label>
        <span class="muted small">Recipient username</span>
        <input
          type="text"
          placeholder="teammate"
          bind:value={recipient}
          autocomplete="username"
        />
      </label>
      <label>
        <span class="muted small">Planned date</span>
        <input type="date" bind:value={date} />
      </label>
      <label>
        <span class="load-option"><input type="checkbox" bind:checked={omitLoads} /> Let them choose their own weights</span>
        <span class="muted small">Removes kg fields from their copy. Check titles, cues and notes for any weights you typed.</span>
      </label>
      <label>
        <span class="muted small">Message (optional)</span>
        <textarea rows="2" bind:value={message} maxlength="240" placeholder="Optional note"></textarea>
      </label>
    </div>
    <div class="actions">
      <button class="primary" onclick={submit} disabled={loading}>Share</button>
      <button class="ghost" onclick={close}>Cancel</button>
    </div>
    {/if}
    {#if status}<p class="status">{status}</p>{/if}
    {#if error}<p class="error">{error}</p>{/if}
  </div>
{/if}

<style>
  .share-modal .register { background: var(--color-accent); color: var(--color-on-accent); border-radius: var(--radius-control);
    padding: .7rem; text-decoration: none; text-align: center; font-weight: 600; }
  p { margin: 0; line-height: 1.5; }
  .load-option { display: flex; gap: .55rem; align-items: center; }
  .load-option input[type=checkbox] { width: 1.15rem; height: 1.15rem; min-height: 0; accent-color: var(--color-accent); }
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in srgb, var(--color-surface-1) 60%, transparent);
    backdrop-filter: blur(6px);
    z-index: 80;
  }
  .share-modal {
    position: fixed;
    z-index: 90;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(520px, calc(100vw - 2rem));
    max-height: 91dvh; overflow-y: auto; overflow-wrap: anywhere;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    background: var(--color-surface-2);
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  h3 {
    margin: 0;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  input,
  textarea {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    padding: 0.55rem 0.7rem;
    background: var(--color-surface-1);
    color: var(--color-text-primary);
  }
  textarea {
    resize: vertical;
  }
  .actions {
    display: flex;
    gap: 0.5rem;
    justify-content: flex-end;
  }
  button.primary {
    background: var(--color-accent);
    color: var(--color-on-accent);
    border: none;
  }
  button {
    padding: 0.55rem 0.8rem;
    border-radius: var(--radius-control);
    border: 1px solid var(--color-border);
    background: var(--color-surface-1);
    color: var(--color-text-primary);
    cursor: pointer;
  }
  .ghost {
    background: transparent;
  }
  .status {
    color: var(--color-success);
  }
  .error {
    color: var(--color-danger);
  }
</style>
