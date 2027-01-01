<script lang="ts">
  import { onMount } from 'svelte'
  import { computePlanTotals } from '$lib/timer/lib/planTotals'
  import ActionMenu from '$lib/components/ActionMenu.svelte'
  import { formatDateTime } from '$lib/format/date'
  import { pushToast } from '$lib/stores/toasts'
  import { modal } from '$lib/actions/modal'

  type Workout = {
    id: string
    name: string
    description?: string
    yaml_source?: string
    plan_json?: { wod?: { version?: number } }
    updated_at?: number
    is_template?: boolean
    owner_id?: string | null
  }

  let workouts: Workout[] = $state([])
  let loading = $state(false)
  let error = $state('')
  let confirmDeleteName = $state('')
  let confirmDeleteId: string | null = $state(null)
  let deleteError = $state('')
  let deleteStatus = $state('')
  let searchTerm = $state('')
  let filterMode: 'all' | 'mine' | 'templates' = $state('all')
  let indexedWorkouts = $derived(workouts.map((workout) => ({
    ...workout,
    searchText: [workout.name, workout.description].join(' ').toLowerCase(),
    duration: computePlanTotals(workout.plan_json).total
  })).sort((a, b) => (Number(b.updated_at) || 0) - (Number(a.updated_at) || 0)
    || (a.name ?? '').localeCompare(b.name ?? '')))

  let tokens = $derived(searchTerm.toLowerCase().trim().split(/\s+/))
  let visibleWorkouts = $derived(indexedWorkouts.filter((workout) =>
    (filterMode === 'all' || !!workout.is_template === (filterMode === 'templates')) &&
    tokens.every((token) => workout.searchText.includes(token))
  ))

  const durationLabel = (s: number) => [Math.floor(s / 60) ? `${Math.floor(s / 60)} min` : '',
    s % 60 ? `${Math.round(s % 60)} s` : ''].filter(Boolean).join(' ')

  const loadWorkouts = async () => {
    loading = true
    error = ''
    try {
      const res = await fetch('/api/workouts')
      if (!res.ok) throw new Error('Failed to load workouts')
      const data = await res.json()
      workouts = data?.workouts ?? []
    } catch (err) {
      const message = (err as any)?.message ?? 'Failed to load workouts'
      error = message
      pushToast(message, 'error')
    } finally {
      loading = false
    }
  }

  const copyYaml = async (yaml?: string) => {
    if (!yaml) return
    try {
      await navigator.clipboard.writeText(yaml)
      pushToast('Copied workout YAML', 'success')
    } catch (err) {
      pushToast('Copy failed', 'error')
    }
  }

  const requestDeleteWorkout = (id: string, isTemplate?: boolean) => {
    if (isTemplate) return
    const target = workouts.find((w) => w.id === id)
    confirmDeleteName = target?.name || ''
    confirmDeleteId = id
    deleteError = ''
    deleteStatus = ''
  }

  const closeDeleteConfirm = () => {
    confirmDeleteId = null
    deleteError = ''
    deleteStatus = ''
  }

  const deleteWorkout = async (id: string, isTemplate?: boolean) => {
    if (isTemplate) return
    deleteStatus = 'Deleting…'
    deleteError = ''
    try {
      const res = await fetch(`/api/workouts/${id}`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data?.error) throw new Error(data?.error ?? 'Delete failed')
      workouts = workouts.filter((w) => w.id !== id)
      closeDeleteConfirm()
      deleteStatus = 'Deleted'
      pushToast('Workout deleted.', 'success')
      setTimeout(() => (deleteStatus = ''), 1500)
    } catch (err) {
      deleteStatus = ''
      deleteError = (err as any)?.message ?? 'Delete failed'
      pushToast(deleteError, 'error')
    }
  }

  const startInTimer = (id: string) => {
    if (!id) return
    window.location.href = `/timer?workout=${encodeURIComponent(id)}`
  }

  const startInBigPicture = (id: string) => {
    if (!id) return
    window.location.href = `/big-picture?workout=${encodeURIComponent(id)}`
  }

  onMount(loadWorkouts)
</script>

<div class="workouts-page">
  <header class="route-heading">
    <h1>Workouts</h1>
    <a class="wod-entry" href="/wod"><i class="ri-equalizer-line" aria-hidden="true"></i>Build WOD</a>
  </header>

  {#if loading}
    <p>Loading…</p>
  {:else if error}
    <p class="error">{error}</p>
  {:else if workouts.length === 0}
    <p>No workouts found yet.</p>
  {:else}
    <div class="toolbar">
      <label class="search">
        <i class="ri-search-line" aria-hidden="true"></i>
        <input
        type="search"
        aria-label="Search workouts"
        placeholder="Search workouts…"
        bind:value={searchTerm}
        autocomplete="off"
        />
      </label>
      <div class="segmented" role="group" aria-label="Workout filters">
        <button class={{ active: filterMode === 'all' }} aria-pressed={filterMode === 'all'} type="button" onclick={() => (filterMode = 'all')}>
          All
        </button>
        <button
          class={{ active: filterMode === 'mine' }}
          aria-pressed={filterMode === 'mine'}
          type="button"
          onclick={() => (filterMode = 'mine')}
        >
          Mine
        </button>
        <button
          class={{ active: filterMode === 'templates' }}
          aria-pressed={filterMode === 'templates'}
          type="button"
          onclick={() => (filterMode = 'templates')}
        >
          Templates
        </button>
      </div>
      <p class="muted small count">{visibleWorkouts.length} shown</p>
    </div>

    {#if visibleWorkouts.length === 0}
      <div class="empty-state"><h2>No matching workouts</h2><p>Try another search or show the full library.</p><button class="ghost" onclick={() => { searchTerm = ''; filterMode = 'all' }}>Clear filters</button></div>
    {:else}
    <div class="list">
      {#each visibleWorkouts as workout (workout.id)}
        <article class="card">
          <div class="meta">
            <div class="title-row">
              <h3>{workout.name}</h3>
              {#if workout.is_template}
                <span class="badge">Template</span>
              {/if}
            </div>
            {#if workout.description}
              <p class="muted">{workout.description}</p>
            {/if}
            <div class="muted small details">
              {#if workout.duration}
                <span><i class="ri-time-line" aria-hidden="true"></i> {durationLabel(workout.duration)}</span>
              {/if}
              {#if workout.updated_at}<span>Updated {formatDateTime(workout.updated_at)}</span>{/if}
            </div>
          </div>
          <div class="actions">
            <button class="primary" onclick={() => startInTimer(workout.id)}><i class="ri-play-fill" aria-hidden="true"></i> Start workout</button>
            <button class="ghost" onclick={() => startInBigPicture(workout.id)}><i class="ri-layout-right-line" aria-hidden="true"></i> Big Picture</button>
            <ActionMenu context={workout.name}>
              {#if workout.plan_json?.wod}
                <a href={'/wod?workout=' + encodeURIComponent(workout.id)}>Adapt WOD</a>
              {/if}
              <button type="button" onclick={() => copyYaml(workout.yaml_source)}>Copy YAML</button>
              {#if !workout.is_template}
                <button class="danger" type="button" onclick={() => requestDeleteWorkout(workout.id)}>Delete</button>
              {/if}
            </ActionMenu>
          </div>
        </article>
      {/each}
    </div>
    {/if}
  {/if}

  {#if confirmDeleteId}
    <div
      class="modal-backdrop"
      role="button"
      tabindex="0"
      aria-label="Close modal"
      onclick={closeDeleteConfirm}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && closeDeleteConfirm()}
    ></div>
    <div class="confirm-modal" role="dialog" aria-modal="true" aria-label="Delete workout" {@attach modal(() => ({ onClose: closeDeleteConfirm }))}>
      <p>Delete this workout?</p>
      {#if confirmDeleteName}<p class="muted small">{confirmDeleteName}</p>{/if}
      {#if deleteError}<p class="error small">{deleteError}</p>{/if}
      <div class="actions">
        <button
          class="ghost"
          onclick={closeDeleteConfirm}
        >
          Cancel
        </button>
        <button
          class="danger"
          disabled={deleteStatus === 'Deleting…'}
          onclick={() => confirmDeleteId && deleteWorkout(confirmDeleteId)}
        >
          {deleteStatus || 'Delete'}
        </button>
      </div>
    </div>
  {/if}

</div>

<style>
  .workouts-page {
    max-width: 1120px;
    width: 100%;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .toolbar {
    display: flex;
    gap: 0.6rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .search {
    display: flex;
    align-items: center;
    position: relative;
    flex: 1;
    min-width: min(280px, 100%);
  }
  .search i { position: absolute; left: .85rem; color: var(--color-text-muted); }
  .toolbar input[type='search'] {
    width: 100%;
    min-height: calc(var(--control-height) + 2px);
    border-radius: var(--radius-control);
    border: 1px solid var(--color-border);
    background: var(--color-surface-2);
    color: var(--color-text-primary);
    padding: .5rem .85rem .5rem 2.45rem;
    font-size: .95rem;
  }
  .segmented {
    display: inline-flex;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    overflow: hidden;
    background: var(--color-surface-2);
  }
  .segmented button {
    border: none;
    border-radius: 0;
    border-right: 1px solid var(--color-border);
    background: transparent;
    padding: 0.55rem 0.75rem;
    cursor: pointer;
    color: var(--color-text-primary);
  }
  .segmented button:last-child {
    border-right: none;
  }
  .segmented button.active {
    background: color-mix(in srgb, var(--color-accent) 22%, transparent);
    color: var(--color-text-primary);
  }
  .count {
    margin: 0;
  }
  header h1 {
    margin: 0;
  }
  .list {
    display: flex;
    flex-direction: column;
    background: var(--color-surface-1);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
  }
  .card + .card { border-top: 1px solid var(--color-border); }
  .card {
    padding: 1rem 1.15rem;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.75rem;
    align-items: center;
  }
  .title-row {
    flex-wrap: wrap;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .badge {
    padding: .12rem .4rem;
    border-radius: 4px;
    background: var(--color-surface-3);
    font-size: .74rem;
    font-weight: 550;
    color: var(--color-text-secondary);
  }
  .details { display: flex; flex-wrap: wrap; gap: .3rem 1rem; }
  .details span:first-child:not(:only-child) { color: var(--color-text-secondary); }
  .muted {
    color: var(--color-text-muted);
    margin: 0;
    font-size: .92rem;
  }
  .muted.small {
    font-size: .79rem;
  }
  .meta {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  h3 { margin: 0; }
  .meta { min-width: 0; overflow-wrap: anywhere; }
  button {
    min-height: var(--control-height);
    padding: 0.45rem 0.8rem;
    border-radius: var(--radius-control);
    border: 1px solid var(--color-border);
    background: var(--color-surface-1);
    color: var(--color-text-primary);
    cursor: pointer;
    white-space: nowrap;
  }
  button.primary {
    background: var(--color-accent);
    color: var(--color-on-accent);
    border: none;
  }
  button.danger {
    border-color: var(--color-danger);
    color: var(--color-danger);
  }
  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .ghost {
    background: transparent;
  }
  .error {
    color: var(--color-danger);
  }
  .error.small {
    font-size: 0.9rem;
  }
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    z-index: 10;
  }
  .confirm-modal {
    position: fixed;
    z-index: 11;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    padding: 1rem;
    border-radius: var(--radius-control);
    min-width: 280px;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.35);
  }
  .confirm-modal .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  @media (max-width: 780px) {
    .card {
      padding: .9rem;
      grid-template-columns: minmax(0, 1fr);
    }
    .actions {
      width: 100%;
      justify-content: flex-start;
      gap: 0.5rem;
    }
    .card .actions { gap: .35rem; }
    .card .actions button { padding-inline: .5rem; }
    .card .actions button i { display: none; }
    .toolbar input[type='search'] { font-size: 1rem; }
    button {
      width: auto;
      min-width: 44px;
    }
  }
</style>
