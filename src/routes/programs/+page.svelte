<script lang="ts">
  import { onMount } from 'svelte'
  import { defaultDepTotalWorkSpec, type DepTotalWorkSpec } from '$lib/programming/adapters/dep-total-work'
  import { modal } from '$lib/actions/modal'
  import { pushToast } from '$lib/stores/toasts'

  type ProgramWorkout = {
    id: string
    planned_workout_id?: string | null
    completed_workout_id?: string | null
    cycle_index: number
    day_index: number
    role: string
    title: string
    planned_for?: number | null
    status: string
    planned_metrics: Record<string, any>
    actual_metrics?: Record<string, any> | null
  }

  type ProgramRun = {
    id: string
    kind: string
    title: string
    status: string
    spec: DepTotalWorkSpec
    workouts: ProgramWorkout[]
    summary: Record<string, any>
    created_at: number
    updated_at: number
  }

  type PreviewWorkout = {
    title: string
    cycleIndex: number
    dayIndex: number
    role: string
    plannedFor: number
    yamlSource: string
    plannedMetrics: Record<string, any>
  }

  let view: 'overview' | 'builder' = $state('overview')
  let reviewedRun: ProgramRun | null = $state(null)
  let reviewedWorkouts: PreviewWorkout[] = $state([])
  let reviewing = $state(false)
  let previewKey = $state('')
  let spec: DepTotalWorkSpec = $state(defaultDepTotalWorkSpec())
  let runs: ProgramRun[] = $state([])
  let selectedRun = $state<ProgramRun | null>(null)
  let previewWorkouts: PreviewWorkout[] = $state([])
  let compareCandidates: ProgramRun[] = $state([])
  let loading = $state(false)
  let previewLoading = $state(false)
  let saving = $state(false)
  let generating = $state(false)
  let compareLoading = $state(false)
  let compareRequested = $state(false)
  let error = $state('')
  let selectedPreview: PreviewWorkout | null = $state(null)

  const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value))
  const dayNames = ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5', 'Day 6']

  const formatDate = (ts?: number | null) =>
    ts ? new Date(ts).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : '-'

  const formatWork = (value: any) => {
    const n = Number(value)
    return Number.isFinite(n) ? Math.round(n).toLocaleString() : '-'
  }

  const resetToDefaults = () => {
    spec = defaultDepTotalWorkSpec()
    previewWorkouts = []
    selectedPreview = null
  }

  const toggleRestAfter = (day: number) => {
    const set = new Set(spec.schedule.restAfterDays)
    if (set.has(day)) {
      set.delete(day)
    } else {
      set.add(day)
    }
    spec = {
      ...spec,
      schedule: {
        ...spec.schedule,
        restAfterDays: Array.from(set).sort((a, b) => a - b)
      }
    }
  }

  const loadPrograms = async () => {
    loading = true
    error = ''
    try {
      const res = await fetch('/api/program-runs')
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Failed to load programs')
      runs = data?.items ?? []
      if (!selectedRun && runs.length) selectedRun = runs[0]
    } catch (err) {
      error = (err as any)?.message ?? 'Failed to load programs'
      pushToast(error, 'error')
    } finally {
      loading = false
    }
  }

  const refreshRun = async (id: string) => {
    const res = await fetch(`/api/program-runs/${id}`)
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data?.error ?? 'Failed to load program run')
    selectedRun = data.item
    runs = runs.map((run) => (run.id === data.item.id ? data.item : run))
  }

  const previewSpec = async () => {
    if (previewLoading) return
    const requestedSpec = JSON.stringify(spec)
    previewLoading = true
    error = ''
    try {
      const res = await fetch('/api/program-runs/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: `{"spec":${requestedSpec}}`
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Preview failed')
      if (JSON.stringify(spec) !== requestedSpec) return
      spec = data.spec
      previewWorkouts = data.workouts ?? []
      selectedPreview = previewWorkouts[0] ?? null
      previewKey = JSON.stringify(spec)
    } catch (err) {
      error = (err as any)?.message ?? 'Preview failed'
      pushToast(error, 'error')
    } finally {
      previewLoading = false
    }
  }

  const createRun = async () => {
    if (saving || !previewCurrent || previewLoading) return null
    saving = true
    error = ''
    try {
      const res = await fetch('/api/program-runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spec })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Failed to save program')
      selectedRun = data.item
      runs = [data.item, ...runs.filter((run) => run.id !== data.item.id)]
      view = 'overview'
      pushToast('Program draft saved.', 'success')
      return data.item as ProgramRun
    } catch (err) {
      error = (err as any)?.message ?? 'Failed to save program'
      pushToast(error, 'error')
      return null
    } finally {
      saving = false
    }
  }

  const generateRun = async (run: ProgramRun | null = selectedRun) => {
    if (!run || generating) return
    generating = true
    error = ''
    try {
      const res = await fetch(`/api/program-runs/${run.id}/generate`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Failed to generate planner entries')
      selectedRun = data.item
      runs = runs.map((item) => (item.id === data.item.id ? data.item : item))
      reviewedRun = null
      pushToast(`Added ${data?.planned?.length ?? 0} workouts to Planner.`, 'success')
    } catch (err) {
      error = (err as any)?.message ?? 'Failed to generate planner entries'
      pushToast(error, 'error')
    } finally {
      generating = false
    }
  }

  const reviewSchedule = async (run: ProgramRun) => {
    if (reviewing) return
    reviewing = true
    error = ''
    try {
      const response = await fetch('/api/program-runs/preview', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ spec: run.spec })
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not preview schedule')
      reviewedWorkouts = data.workouts ?? []
      reviewedRun = run
    } catch (err) { error = err instanceof Error ? err.message : 'Could not preview schedule' }
    finally { reviewing = false }
  }

  const selectRun = async (run: ProgramRun) => {
    selectedRun = run
    compareCandidates = []
    compareRequested = false
    try {
      await refreshRun(run.id)
    } catch (err) {
      pushToast((err as any)?.message ?? 'Failed to refresh program', 'error')
    }
  }

  const compareRun = async () => {
    if (!selectedRun) return
    compareLoading = true
    compareRequested = true
    try {
      const res = await fetch(`/api/program-runs/${selectedRun.id}/compare`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Failed to compare program runs')
      selectedRun = data.source
      compareCandidates = data.candidates ?? []
    } catch (err) {
      pushToast((err as any)?.message ?? 'Failed to compare program runs', 'error')
    } finally {
      compareLoading = false
    }
  }

  const openTimer = (plannedId?: string | null) => {
    if (!plannedId) return
    window.location.href = `/timer?planned=${encodeURIComponent(plannedId)}`
  }

  const openBigPicture = (plannedId?: string | null) => {
    if (!plannedId) return
    window.location.href = `/big-picture?planned=${encodeURIComponent(plannedId)}`
  }

  onMount(loadPrograms)
  let previewCurrent = $derived(!!previewWorkouts.length && previewKey === JSON.stringify(spec))
  let nextWorkout = $derived(selectedRun?.workouts?.filter(workout => workout.planned_workout_id && !workout.completed_workout_id && workout.status !== 'completed').sort((a, b) => (a.planned_for ?? 0) - (b.planned_for ?? 0))[0])
</script>

<div class="programs-page">
  <header class="programs-header route-heading">
    <h1>Programs</h1>
    {#if view === 'overview'}<button class="primary" type="button" onclick={() => view = 'builder'}><i class="ri-add-line" aria-hidden="true"></i> Create program</button>
    {:else}<button class="ghost" type="button" onclick={() => view = 'overview'}><i class="ri-arrow-left-line" aria-hidden="true"></i> Back to my programs</button>{/if}
  </header>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if view === 'builder'}
    <div class="builder-intro"><span class="step-marker">1</span><span>Configure your program</span><span class="step-divider">→</span><span class="step-marker">2</span><span>Preview & save draft</span><span class="step-divider">→</span><span class="step-marker">3</span><span>Add to Planner</span></div>
  <section class="panel wizard">
      <div class="section-head">
        <h2>DEP Total Work</h2><button class="ghost small" type="button" onclick={resetToDefaults}>Restore defaults</button>

      </div>

      <div class="form-grid">
        <label>
          Program title
          <input bind:value={spec.title} />
        </label>
        <label>
          Start date
          <input type="date" bind:value={spec.startDate} />
        </label>
        <label>
          Microcycles
          <input type="number" min="1" max="12" bind:value={spec.schedule.microcycles} />
        </label>
        <label>
          Projected N change / microcycle
          <input type="number" bind:value={spec.progression.projectedRepsPerMicrocycle} />
        </label>
      </div>

      <h3>Primary</h3>
      <div class="form-grid">
        <label>
          Exercise
          <input bind:value={spec.primary.exercise} />
        </label>
        <label>
          High load
          <input type="number" min="1" step="0.5" bind:value={spec.primary.highLoad} />
        </label>
        <label>
          Low load
          <input type="number" min="1" step="0.5" bind:value={spec.primary.lowLoad} />
        </label>
        <label>
          Day 1 N
          <input type="number" min="1" bind:value={spec.primary.baselineReps} />
        </label>
        <label>
          Baseline status
          <select bind:value={spec.primary.baselineStatus}>
            <option value="valid">valid</option>
            <option value="provisional">provisional</option>
            <option value="projected">projected</option>
          </select>
        </label>
        <label>
          Test minutes
          <input type="number" min="1" bind:value={spec.primary.testDurationMinutes} />
        </label>
        <label>
          Symmetry multiple
          <input type="number" min="1" bind:value={spec.primary.symmetryMultiple} />
        </label>
        <label>
          Counter mode
          <select bind:value={spec.primary.repCounterMode}>
            <option value="lockout">lockout</option>
            <option value="swing">swing</option>
            <option value="disabled">disabled</option>
          </select>
        </label>
      </div>

      <h3>Workout Format</h3>
      <div class="form-grid">
        <label>
          Warmup minutes
          <input type="number" min="0" bind:value={spec.workoutFormat.warmupMinutes} />
        </label>
        <label>
          Cooldown minutes
          <input type="number" min="0" bind:value={spec.workoutFormat.cooldownMinutes} />
        </label>
        <label>
          Transition minutes
          <input type="number" min="0" bind:value={spec.workoutFormat.transitionMinutes} />
        </label>
        <label>
          Primary format
          <select bind:value={spec.workoutFormat.primaryFormat}>
            <option value="emom">EMOM minute tracking</option>
            <option value="continuous">continuous block</option>
          </select>
        </label>
        <label>
          Primary minutes
          <input type="number" min="1" bind:value={spec.workoutFormat.primaryMinutes} />
        </label>
      </div>

      <h3>Calendar Rest Days</h3>
      <div class="rest-days">
        {#each dayNames as label, idx}
          {const day = $derived(idx + 1)}
          <label class="check">
            <input
              type="checkbox"
              checked={spec.schedule.restAfterDays.includes(day)}
              onchange={() => toggleRestAfter(day)}
            />
            Rest after {label}
          </label>
        {/each}
      </div>

      <h3>Secondary Work</h3>
      <div class="secondary-scroller">
      <div class="secondary-list">
        {#each spec.secondary as slot, idx}
          <div class="secondary-row">
            <div class="day-label">Day {idx + 1}</div>
            <label class="check">
              <input type="checkbox" bind:checked={slot.enabled} />
              On
            </label>
            <label class="secondary-exercise">Exercise<input aria-label="Secondary exercise" bind:value={slot.exercise} /></label>
            <label class="secondary-format">Format<select aria-label="Secondary format" bind:value={slot.format}>
              <option value="none">none</option>
              <option value="lr-emom">left/right EMOM</option>
              <option value="timed">timed block</option>
              <option value="regular-sets">regular sets</option>
            </select></label>
            <label>
              Load (kg)
              <input type="number" step="0.5" bind:value={slot.load} />
            </label>
            <label>
              Minutes
              <input type="number" min="1" bind:value={slot.minutes} />
            </label>
            <label>
              Rounds
              <input type="number" min="1" bind:value={slot.rounds} />
            </label>
            <label>
              Sets
              <input type="number" min="1" bind:value={slot.sets} />
            </label>
            <label>
              Work (seconds)
              <input type="number" min="10" bind:value={slot.workSeconds} />
            </label>
            <label>
              Rest (seconds)
              <input type="number" min="0" bind:value={slot.restSeconds} />
            </label>
            <label class="secondary-counter">Rep counter<select aria-label="Secondary counter mode" bind:value={slot.repCounterMode}>
              <option value="disabled">counter off</option>
              <option value="lockout">lockout</option>
              <option value="swing">swing</option>
            </select></label>
          </div>
        {/each}
      </div>
      </div>
  </section>

  {#if previewWorkouts.length}
    <section class="panel">
      <div class="section-head">
        <h2>Preview</h2>
        <p class="muted small">{previewCurrent ? `${previewWorkouts.length} workouts ready to review` : 'Settings changed — refresh the preview'}</p>
      </div>
      <div class="day-table">
        <div class="table-head">
          <span>Date</span><span>Day</span><span>Role</span><span>Primary</span><span>Work</span><span></span>
        </div>
        {#each previewWorkouts as workout}
          <button type="button" class="table-row" onclick={() => (selectedPreview = workout)}>
            <span>{formatDate(workout.plannedFor)}</span>
            <span>C{workout.cycleIndex}D{workout.dayIndex}</span>
            <span>{workout.role}</span>
            <span>{workout.plannedMetrics.primaryReps} reps @ {workout.plannedMetrics.primaryLoad}kg</span>
            <span>{formatWork(workout.plannedMetrics.primaryWork)}</span>
            <span>YAML</span>
          </button>
        {/each}
      </div>
      {#if selectedPreview}
        <details class="yaml-preview">
          <summary>{selectedPreview.title}</summary>
          <pre>{selectedPreview.yamlSource}</pre>
        </details>
      {/if}
    </section>
  {/if}

    <div class="builder-actions">
      <p>Saving a draft does not add workouts to your calendar.</p>
      <button class="ghost" type="button" disabled={previewLoading || saving} onclick={previewSpec}>{previewLoading ? 'Previewing…' : 'Preview'}</button>
      <button class="primary" type="button" disabled={saving || previewLoading || !previewCurrent} onclick={createRun}>{saving ? 'Saving…' : 'Save draft'}</button>
    </div>
  {:else}
  <section class="panel runs runs-bar">
    <div class="section-head">
      <div>
        <h2>My programs</h2>

      </div>
      <div class="header-actions">
        <button type="button" class="ghost small" onclick={loadPrograms} disabled={loading}>
          <i class="ri-refresh-line" aria-hidden="true"></i> Refresh
        </button>

      </div>
    </div>
    {#if loading}
      <p class="muted">Loading...</p>
    {:else if runs.length === 0}
      <p class="muted compact-empty">No programs yet. Create a program to organize your next training block.</p>
    {:else}
      <div class="run-list">
        {#each runs as run}
          <button
            type="button"
            class={{ active: selectedRun?.id === run.id }}
            onclick={() => selectRun(run)}
          >
            <strong>{run.title}</strong>
            <span>{run.status} · {run.workouts?.length ?? 0} days</span>
          </button>
        {/each}
      </div>
    {/if}
  </section>

  {#if selectedRun}
    <section class="panel">
      <div class="section-head">
        <div>
          <h2>{selectedRun.title}</h2>
          <p class="muted small">{selectedRun.status} · {selectedRun.kind}</p>
        </div>
        <div class="header-actions">
          <button type="button" class="ghost" onclick={() => selectedRun && reviewSchedule(selectedRun)} disabled={reviewing || generating || selectedRun.workouts.length > 0}>
            {reviewing ? 'Preparing review…' : selectedRun.workouts.length ? 'Added to Planner' : 'Add to Planner'}
          </button>
          <button type="button" class="ghost" onclick={compareRun} disabled={compareLoading}>
            {compareLoading ? 'Comparing...' : 'Compare'}
          </button>
        </div>
      </div>

      {#if nextWorkout}
        <div class="next-workout">
          <div><p class="eyebrow">Next session</p><h3>{nextWorkout.title}</h3><p>{formatDate(nextWorkout.planned_for)} · {nextWorkout.planned_metrics.primaryReps ?? '—'} reps @ {nextWorkout.planned_metrics.primaryLoad ?? '—'} kg</p></div>
          <button class="primary" type="button" onclick={() => openBigPicture(nextWorkout.planned_workout_id)}>Start workout</button>
        </div>
      {/if}
      {#if selectedRun.summary.totalDays}<progress aria-label="Program completion" max={selectedRun.summary.totalDays} value={selectedRun.summary.completedDays ?? 0}></progress>{/if}
      <div class="metric-strip">
        <div><span>Days</span><strong>{selectedRun.summary.completedDays ?? 0}/{selectedRun.summary.totalDays ?? 0}</strong></div>
        <div><span>Planned work</span><strong>{formatWork(selectedRun.summary.plannedPrimaryWork)}</strong></div>
        <div><span>Actual work</span><strong>{formatWork(selectedRun.summary.actualPrimaryWork)}</strong></div>
        <div><span>Completion</span><strong>{selectedRun.summary.completionPercent ?? '-'}%</strong></div>
      </div>

      {#if selectedRun.workouts.length === 0}
        <p class="muted">This run is saved but has not generated planner entries yet.</p>
      {:else}
        <div class="day-table">
          <div class="table-head">
            <span>Date</span><span>Day</span><span>Status</span><span>Planned</span><span>Actual</span><span>Actions</span>
          </div>
          {#each selectedRun.workouts as workout}
            <div class="table-row static">
              <span>{formatDate(workout.planned_for)}</span>
              <span>C{workout.cycle_index}D{workout.day_index} · {workout.role}</span>
              <span>{workout.status}</span>
              <span>{workout.planned_metrics.primaryReps} @ {workout.planned_metrics.primaryLoad}kg</span>
              <span>
                {#if workout.actual_metrics}
                  {workout.actual_metrics.primaryReps ?? workout.actual_metrics.totalReps ?? '-'} reps
                {:else}
                  -
                {/if}
              </span>
              <span class="row-actions">
                <button type="button" class="ghost small" onclick={() => openTimer(workout.planned_workout_id)} disabled={!workout.planned_workout_id}>Timer</button>
                <button type="button" class="ghost small" onclick={() => openBigPicture(workout.planned_workout_id)} disabled={!workout.planned_workout_id}>Big Picture</button>
              </span>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  {/if}

  {#if compareCandidates.length}
    <section class="panel">
      <div class="section-head">
        <h2>Run Comparison</h2>
        <p class="muted small">Same program type, newest first</p>
      </div>
      <div class="compare-grid">
        {#each compareCandidates as candidate}
          <article>
            <h3>{candidate.title}</h3>
            <p class="muted small">{candidate.status} · {formatDate(candidate.created_at)}</p>
            <div class="metric-strip compact">
              <div><span>Days</span><strong>{candidate.summary.completedDays ?? 0}/{candidate.summary.totalDays ?? 0}</strong></div>
              <div><span>Planned</span><strong>{formatWork(candidate.summary.plannedPrimaryWork)}</strong></div>
              <div><span>Actual</span><strong>{formatWork(candidate.summary.actualPrimaryWork)}</strong></div>
              <div><span>Done</span><strong>{candidate.summary.completionPercent ?? '-'}%</strong></div>
            </div>
          </article>
        {/each}
      </div>
    </section>
  {:else if compareRequested && selectedRun}
    <section class="panel compare-empty">
      <h2>Run Comparison</h2>
      <p class="muted">No other {selectedRun.kind} runs are available yet.</p>
    </section>
  {/if}
  {/if}
</div>

{#if reviewedRun}
  <div class="schedule-backdrop">
    <div class="schedule-review" role="dialog" aria-modal="true" aria-label="Review program schedule" tabindex="-1" {@attach modal(() => ({ onClose: () => { if (!generating) reviewedRun = null } }))}>
      <p class="eyebrow">Ready for your calendar</p><h2>Add {reviewedWorkouts.length} workouts?</h2>
      <p>{reviewedRun.title}</p>
      {#if reviewedWorkouts.length}<p class="muted">{formatDate(reviewedWorkouts[0].plannedFor)} – {formatDate(reviewedWorkouts.at(-1)?.plannedFor)}</p>{/if}
      <div class="schedule-list">{#each reviewedWorkouts as workout}<div><span>{formatDate(workout.plannedFor)}</span><strong>{workout.title}</strong><span>{workout.plannedMetrics.primaryReps} reps @ {workout.plannedMetrics.primaryLoad} kg</span></div>{/each}</div>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="header-actions"><button class="ghost" disabled={generating} onclick={() => reviewedRun = null}>Cancel</button><button class="primary" disabled={generating || !reviewedWorkouts.length} onclick={() => generateRun(reviewedRun)}>{generating ? 'Adding…' : 'Confirm and add to Planner'}</button></div>
    </div>
  </div>
{/if}

<style>
  .builder-intro { display: flex; gap: 0.65rem; flex-wrap: wrap; align-items: center; margin-bottom: 1.5rem; color: var(--color-text-muted); font-size: 0.85rem; }
  .step-marker { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; background: var(--color-surface-3); color: var(--color-text-primary); font-weight: 700; }
  .builder-actions { position: sticky; bottom: 0.5rem; z-index: 8; display: flex; align-items: center; gap: 0.65rem; padding: 0.85rem; background: var(--color-surface-1); border: 1px solid var(--color-border); border-radius: var(--radius-card); box-shadow: var(--shadow-card); }
  .builder-actions p { margin: 0 auto 0 0; color: var(--color-text-muted); font-size: 0.85rem; }
  .next-workout { display: flex; align-items: center; justify-content: space-between; gap: 1rem; background: var(--color-surface-2); padding: 1.25rem; border-radius: var(--radius-card); margin-block: 1.25rem; }
  .next-workout h3 { margin-bottom: 0.35rem; } .next-workout p { margin-bottom: 0; }
  progress { accent-color: var(--color-accent); width: 100%; height: 7px; }
  .schedule-backdrop { position: fixed; inset: 0; z-index: 180; background: rgba(0,0,0,0.5); display: grid; place-items: center; padding: 1rem; }
  .schedule-review { width: min(620px, 100%); max-height: calc(100dvh - 2rem); overflow: auto; padding: 1.5rem; border-radius: var(--radius-card); background: var(--color-surface-1); }
  .schedule-list { display: grid; gap: 0.5rem; max-height: 45dvh; overflow-y: auto; margin-block: 1rem; }
  .schedule-list > div { display: grid; gap: 0.25rem; padding: 0.65rem; border-bottom: 1px solid var(--color-border); font-size: 0.85rem; }
  .primary { background: var(--color-accent); color: var(--color-on-accent); }
  @media (max-width: 720px) {
    .next-workout { align-items: stretch; flex-direction: column; }
    .builder-actions { bottom: 0; flex-wrap: wrap; padding-bottom: max(0.85rem, env(safe-area-inset-bottom)); }
    .builder-actions p { flex-basis: 100%; }
    .builder-actions button { flex: 1; min-height: 48px; }
    .builder-intro { gap: 0.4rem; } .step-divider { display: none; }
  }

  .programs-page {
    max-width: 1680px;
    width: 100%;
    min-width: 0;
    margin: 0 auto;
    padding: 0;
  }

  .programs-header,
  .section-head,
  .header-actions {
    display: flex;
    gap: 1rem;
    align-items: center;
    justify-content: space-between;
  }

  .programs-header {
    margin-bottom: 1rem;
  }

  .panel {
    background: var(--color-surface-1);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    padding: 1rem;
    margin-bottom: 1rem;
  }

  h1,
  h2,
  h3,
  p {
    margin-top: 0;
  }

  h3 {
    margin: 1.25rem 0 0.6rem;
  }

  .form-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 0.75rem;
  }

  label {
    min-width: 0;
    display: grid;
    gap: 0.35rem;
    font-size: 0.85rem;
    color: var(--color-text-muted);
  }

  input,
  select {
    width: 100%;
    min-width: 0;
    padding: 0.65rem 0.7rem;
    min-height: var(--control-height);
    font: inherit;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    background: var(--color-surface-2);
    color: var(--color-text-primary);
  }

  button {
    min-height: var(--control-height);
    border: 1px solid var(--color-accent);
    background: var(--color-accent);
    color: var(--color-on-accent);
    border-radius: var(--radius-control);
    padding: 0.55rem 0.8rem;
    cursor: pointer;
    font-weight: 700;
  }

  button:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  button.ghost {
    background: transparent;
    color: var(--color-text-primary);
    border-color: var(--color-border);
  }

  button.small,
  .small {
    font-size: 0.82rem;
  }

  .muted {
    color: var(--color-text-muted);
  }

  .eyebrow {
    color: var(--color-accent);
    text-transform: uppercase;
    letter-spacing: 0;
    font-size: 0.78rem;
    margin-bottom: 0.2rem;
  }

  .error {
    color: var(--color-danger);
  }

  .runs-bar {
    padding-bottom: 0.85rem;
  }

  .compact-empty {
    margin-bottom: 0;
  }

  .rest-days {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 0.5rem;
  }

  .check {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    color: var(--color-text-primary);
  }

  .check input {
    width: 20px;
    height: 20px;
    min-height: 0;
  }

  .secondary-list {
    display: grid;
    gap: 0.6rem;
    min-width: 0;
  }

  .secondary-scroller {
    min-width: 0;
    padding-bottom: 0.2rem;
  }

  .secondary-row {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 0.45rem;
    align-items: end;
    padding: 0.55rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
  }

  .secondary-exercise, .secondary-format { grid-column: span 2; }
  .secondary-counter { grid-column: span 2; }
  .day-label {
    font-weight: 800;
    color: var(--color-accent);
    align-self: center;
  }

  .run-list {
    display: flex;
    gap: 0.5rem;
    overflow-x: auto;
    padding-bottom: 0.15rem;
  }

  .run-list button {
    display: grid;
    gap: 0.2rem;
    min-width: 230px;
    max-width: 340px;
    text-align: left;
    background: var(--color-surface-2);
    color: var(--color-text-primary);
    border-color: var(--color-border);
  }

  .run-list button.active {
    border-color: var(--color-accent);
  }

  .day-table {
    display: grid;
    gap: 0.35rem;
  }

  .table-head,
  .table-row {
    display: grid;
    grid-template-columns: 1.1fr 0.9fr 1fr 1.2fr 0.8fr 1fr;
    gap: 0.75rem;
    align-items: center;
  }

  .table-head {
    color: var(--color-text-muted);
    font-size: 0.78rem;
    padding: 0 0.6rem;
  }

  .table-row {
    width: 100%;
    color: var(--color-text-primary);
    background: var(--color-surface-2);
    border-color: var(--color-border);
    text-align: left;
  }

  .table-row.static {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    padding: 0.55rem 0.8rem;
  }

  .row-actions {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }

  .yaml-preview {
    margin-top: 0.75rem;
  }

  pre {
    max-height: 420px;
    overflow: auto;
    padding: 0.8rem;
    border-radius: var(--radius-card);
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
  }

  .metric-strip {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.75rem;
    margin: 0.75rem 0;
  }

  .metric-strip div {
    display: grid;
    gap: 0.2rem;
    padding: 0.75rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    background: var(--color-surface-2);
  }

  .metric-strip span {
    color: var(--color-text-muted);
    font-size: 0.78rem;
  }

  .metric-strip strong {
    font-size: 1.2rem;
  }

  .compare-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 0.75rem;
  }

  .compare-grid article {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    padding: 0.85rem;
    background: var(--color-surface-2);
  }

  .compare-empty {
    border-style: dashed;
  }

  .metric-strip.compact {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media (max-width: 1050px) {
    .programs-header,
    .section-head {
      align-items: flex-start;
      flex-direction: column;
    }

    .table-head {
      display: none;
    }

    .table-row,
    .table-row.static {
      grid-template-columns: 1fr;
    }

    .metric-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 760px) {
    .header-actions {
      width: 100%;
      flex-wrap: wrap;
      justify-content: flex-start;
    }

    .run-list {
      display: grid;
      overflow-x: visible;
    }

    .run-list button {
      max-width: none;
      min-width: 0;
    }

    .metric-strip {
      grid-template-columns: 1fr;
    }
  }
  @media (max-width: 760px) {
    .programs-page { padding: 0; }
    .form-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .secondary-row { grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 0.75rem; gap: 0.75rem; }
    .secondary-exercise, .secondary-format, .secondary-counter { grid-column: 1 / -1; }
    .check { min-height: var(--control-height); }
    .header-actions button { min-height: var(--control-height); }
    .header-actions { gap: 0.5rem; }
    .compare-grid { grid-template-columns: minmax(0, 1fr); }
  }
  @media (max-width: 420px) {
    .form-grid { grid-template-columns: minmax(0, 1fr); }
  }
</style>
