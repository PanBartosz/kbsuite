<script lang="ts">
  import LiftFeedback from './LiftFeedback.svelte'
  import { reviewedEntry } from './liftFeedback'
  import { modal } from '$lib/actions/modal'

  import { type SummaryEntry, summaryMetadata, summaryRpe } from './summaryStore'
  import { completedEntries, type CircuitScore } from './circuit'
  import { repTarget, targetLabel } from '../timer/lib/workoutTargets'
  import { perBell, kgLabel } from '../timer/lib/workoutLoads'

  type CopyIntent = {
    sourceId: string
    targetIds: string[]
    setLabel: string
    copyReps: number | null
    copyWeight: number | null
  }

  const formatDuration = (seconds: number | undefined) => {
    if (!seconds || seconds <= 0) return '—'
    const mins = Math.floor(seconds / 60)
    const secs = Math.round(seconds % 60)
    return mins ? `${mins}m ${secs}s` : `${secs}s`
  }

  interface Props {
    onSave?: (value: { entries: SummaryEntry[] }) => void
    onClose?: (value: { entries: SummaryEntry[] }) => void
    open?: boolean;
    entries?: SummaryEntry[];
    saving?: boolean;
    saveError?: string;
  }

  let {
    onSave, onClose,
    open = false,
    entries = [],
    saving = false,
    saveError = ''
  }: Props = $props();

  let localEntries: SummaryEntry[] = $state.raw([])
  let copyStatus = $state('')
  let showBreaks = $state(false)
  const recorded = (row: SummaryEntry) => $summaryMetadata.phaseSeconds?.[row.phaseIndex]
  const hasTime = (row: SummaryEntry) => recorded(row) !== 0
  const canFill = (row: SummaryEntry) => hasTime(row) &&
    (!row.blockSeconds || (recorded(row) ?? row.blockSeconds) >= row.blockSeconds)
  const displayTime = (row: SummaryEntry) => hasTime(row)
    ? row.blockSeconds ? 'Plan ' + formatDuration(row.durationSeconds) : formatDuration(recorded(row) ?? row.durationSeconds) : 'Skipped'
  const isTimed = (row: SummaryEntry) => !!row.prescription && !row.tasks && !row.plannedReps
  const markTimed = (done: boolean, id?: string) => {
    localEntries = localEntries.map(row => {
      if (!isTimed(row) || (id ? row.id !== id : !canFill(row)) || !row.prescription) return row
      dirtyIds.add(row.id)
      return { ...row, prescription: { ...row.prescription, performed: done } }
    })
  }
  function logSeconds(id: string, value: string) {
    dirtyIds.add(id)
    localEntries = localEntries.map(row => row.id !== id || !row.prescription ? row : {
      ...row, loggedSeconds: Number(value) > 0 ? Number(value) : undefined,
      prescription:{ ...row.prescription, performed:Number(value) > 0 }
    })
  }
  const timed = $derived(localEntries.filter(row => isTimed(row) && canFill(row)))
  const allDone = $derived(timed.every(e => e.prescription?.performed))
  const rows = $derived(showBreaks ? localEntries : localEntries.filter(e => !isRestEntry(e)))
  let pendingCopy: CopyIntent | null = $state(null)
  let dirtyIds = new Set<string>()
  let wasOpen = false
  let lastEntries: SummaryEntry[] = []

  const isRestEntry = (entry: SummaryEntry) =>
    entry.type === 'rest' || entry.type === 'roundRest' || entry.type === 'roundTransition' || entry.type === 'transition'

  const normalizeLabel = (value?: string | null) => (value ?? '').toString().trim().toLowerCase()

  const findMatchingTargets = (source: SummaryEntry) => {
    const baseLabel = normalizeLabel(source.setLabel)
    if (!baseLabel) return []
    return localEntries.filter(
      (row) =>
        row.id !== source.id &&
        canFill(row) && !isRestEntry(row) &&
        (row.bells ?? 1) === (source.bells ?? 1) &&
        normalizeLabel(row.setLabel) === baseLabel
    )
  }

  const countMatchingTargets = (entry: SummaryEntry) => findMatchingTargets(entry).length

  $effect.pre(() => {
    if (open && !wasOpen) {
      localEntries = (entries ?? []).map((e) => ({ ...e }))
      copyStatus = ''
      pendingCopy = null
      dirtyIds = new Set()
    } else if (open && wasOpen && entries !== lastEntries) {
      const localById = new Map(localEntries.map((row) => [row.id, row]))
      localEntries = (entries ?? []).map((incoming) => {
        const local = localById.get(incoming.id)
        if (!local) return { ...incoming }
        if (dirtyIds.has(incoming.id)) return local
        return { ...incoming }
      })
    } else if (!open && wasOpen) {
      copyStatus = ''
      pendingCopy = null
      dirtyIds = new Set()
    }
    wasOpen = open
    lastEntries = entries
  })

  const updateEntry = (id: string, value: number | null) => {
    dirtyIds.add(id)
    localEntries = localEntries.map((row) =>
      row.id === id ? { ...row, loggedReps: value ?? null, autoFilled: false } : row
    )
  }

  const updateWeight = (id: string, value: number | null) => {
    dirtyIds.add(id)
    localEntries = localEntries.map((row) => (row.id === id ? { ...row, weight: value ?? null } : row))
  }

  const scoreCircuit = (entry: SummaryEntry, patch: Partial<CircuitScore>) => {
    dirtyIds.add(entry.id)
    localEntries = localEntries.map(row => row.id === entry.id
      ? { ...row, circuit: { ...row.circuit, ...patch } } : row)
  }

  const detected = (row: SummaryEntry) => hasTime(row) && row.autoFilled && row.loggedReps != null && !isRestEntry(row)
  const counted = $derived(new Set(localEntries.filter(detected).map(row=>row.roundLabel)))
  function confirmCounts(round: SummaryEntry) {
    localEntries = localEntries.map(row=>{
      if (row.roundLabel !== round.roundLabel || !detected(row)) return row
      dirtyIds.add(row.id)
      return { ...row, autoFilled:false }
    })
  }
  const confirmTargets = (round: SummaryEntry) => {
    localEntries = localEntries.map(row => {
      if (!canFill(row) || row.roundLabel !== round.roundLabel || row.loggedReps != null || !row.plannedReps) return row
      dirtyIds.add(row.id)
      return { ...row, loggedReps: row.plannedReps, autoFilled: false }
    })
  }
  const unconfirmed = $derived(new Set(localEntries.filter(row => row.prescription && canFill(row) &&
    row.plannedReps && row.loggedReps == null).map(row => row.roundLabel)))

  const untouchedComplex = (e: SummaryEntry) => hasTime(e) && e.tasks?.length && e.prescription && e.targetRounds &&
    e.circuit?.rounds == null && !e.circuit?.extra
  function confirmComplexes() {
    localEntries = localEntries.map(row => {
      if (!untouchedComplex(row)) return row
      dirtyIds.add(row.id)
      return { ...row, circuit:{ rounds:row.targetRounds! } }
    })
  }
  const useWeights = () => {
    localEntries = localEntries.map(row => {
      if (!canFill(row)) return row
      if (row.tasks?.length && !row.prescription) {
        dirtyIds.add(row.id)
        return { ...row, circuit: { ...row.circuit, weights: row.tasks.map((t, i) =>
          row.circuit?.weights?.[i] ?? (t.weight ? perBell(t.weight, t.bells) : null)) } }
      }
      if (!row.plannedWeight || row.weight != null) return row
      dirtyIds.add(row.id)
      return { ...row, weight: row.plannedWeight }
    })
  }

  const handleSave = () => {
    if (!saving) onSave?.({ entries: localEntries })
  }
  const handleClose = () => {
    if (!saving) onClose?.({ entries: localEntries })
  }

  const openCopyConfirm = (entry: SummaryEntry) => {
    pendingCopy = {
      sourceId: entry.id,
      targetIds: findMatchingTargets(entry).map((row) => row.id),
      setLabel: entry.setLabel,
      copyReps: entry.loggedReps ?? null,
      copyWeight: entry.weight ?? null
    }
  }

  const applyCopyToMatches = () => {
    if (!pendingCopy) return
    const { targetIds, copyReps, copyWeight } = pendingCopy
    const targets = new Set(targetIds)
    const hasReps = copyReps !== null && copyReps !== undefined
    const hasWeight = copyWeight !== null && copyWeight !== undefined
    if (!targets.size || (!hasReps && !hasWeight)) {
      pendingCopy = null
      return
    }

    targetIds.forEach((id) => dirtyIds.add(id))
    localEntries = localEntries.map((row) => {
      if (!targets.has(row.id)) return row
      const next = { ...row }
      if (hasReps) { next.loggedReps = copyReps; next.autoFilled = false }
      if (hasWeight) next.weight = copyWeight
      return next
    })

    pendingCopy = null
  }

  const copyToClipboard = async () => {
    const roundOrder: string[] = []
    const roundMap = new Map<
      string,
      { sets: SummaryEntry[] }
    >()

    let results: SummaryEntry[]
    try { results = completedEntries(localEntries, $summaryMetadata.phaseSeconds) }
    catch (e) { copyStatus = e instanceof Error ? e.message : 'Check circuit scores.'; return }
    results.forEach((row) => {
      const round = row.roundLabel || 'Round'
      if (!roundMap.has(round)) {
        roundMap.set(round, { sets: [] })
        roundOrder.push(round)
      }
      roundMap.get(round)!.sets.push(row)
    })

    const lines: string[] = []
    roundOrder.forEach((round) => {
      const bucket = roundMap.get(round)
      if (!bucket) return
      const hasWork = bucket.sets.some((s) => !s.type || s.type === 'work')
      if (!hasWork && bucket.sets.length) {
        const restDur = bucket.sets.find((s) => s.durationSeconds)?.durationSeconds
        const durLabel = restDur ? ` (${formatDuration(restDur)})` : ''
        lines.push(`- Rest${durLabel}`)
        return
      }
      lines.push(`- ${round}:`)
      bucket.sets.forEach((row) => {
        const weight = row.weight ? ' @ ' + (row.prescription ? kgLabel(row.weight,row.prescription.bells) : row.weight) : ''
        const dur = row.durationSeconds ? ` (${formatDuration(row.durationSeconds)})` : ''
        if (row.type && row.type !== 'work') {
          lines.push(`  - Rest${dur}`)
        } else {
          const reps = row.loggedReps != null ? row.loggedReps + (row.loggedReps === 1 ? ' rep' : ' reps')
            : row.prescription?.performed ? 'done' : row.prescription?.clock ? '' : '-'
          const goal = row.prescription?.target ? ' · Target ' + repTarget(row.prescription.target,row.prescription.side) : ''
          const marker = row.autoFilled ? '(auto)' : ''
          lines.push(`  - ${row.setLabel}: ${reps}${weight}${goal}${dur} ${marker}`.trim())
        }
      })
    })

    const text = lines.join('\n')
    try {
      await navigator.clipboard.writeText(text)
      copyStatus = 'Copied!'
      setTimeout(() => (copyStatus = ''), 2000)
    } catch (err) {
      copyStatus = 'Copy failed'
      setTimeout(() => (copyStatus = ''), 2000)
    }
  }
</script>

{#if open}
  <div
    class="backdrop"
    role="button"
    tabindex="0"
    onclick={handleClose}
    onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && handleClose()}
    aria-label="Close summary"
  ></div>
  <div class="modal" role="dialog" aria-label="Workout summary" aria-modal="true" {@attach modal(() => ({ onClose: handleClose }))}>
    <header>
      <div>
        <p class="eyebrow">Workout summary</p>
        <h2>Review and save</h2>
        <p class="save-hint">
          {#if $summaryMetadata.phaseSeconds}
            {formatDuration($summaryMetadata.durationSeconds ?? 0)} on the clock · Bulk actions skip untouched intervals.
          {:else}
            Save this completed session to History.
          {/if}
        </p>
      </div>
      <button class="ghost" disabled={saving} onclick={handleClose} aria-label="Close summary">✕</button>
    </header>

    <section class="toolbar">
      <button class="ghost" type="button" onclick={copyToClipboard}>Copy summary</button>
      {#if localEntries.some(e => e.plannedWeight || e.tasks?.some(t => t.weight))}
        <button class="ghost" type="button" disabled={saving} onclick={useWeights} title="Only fills empty weight fields">Use planned weights</button>
      {/if}
      {#if localEntries.some(untouchedComplex)}
        <button class="ghost" type="button" disabled={saving} onclick={confirmComplexes}>Confirm unscored complexes</button>
      {/if}
      {#if timed.length}
        <button class="ghost" type="button" disabled={saving} onclick={() => markTimed(!allDone)}>
          {allDone ? 'Unmark timed sets' : 'Mark timed sets done'}
        </button>
      {/if}
      <label class="rating">Session RPE
        <select aria-label="Session RPE" bind:value={$summaryRpe} disabled={saving}>
          <option value={null}>Unrated</option>
          {#each Array.from({ length: 10 }, (_, i) => i + 1) as value}
            <option {value}>{value} / 10</option>
          {/each}
        </select>
      </label>
      {#if copyStatus}
        <span class="status">{copyStatus}</span>
      {/if}
    </section>

    <section class="table">
      <LiftFeedback entries={localEntries.filter(hasTime)} disabled={saving} onChange={(id,quality)=>{
        localEntries = localEntries.map(row=>{
          const next = reviewedEntry(row,id,quality)
          if (next !== row) dirtyIds.add(row.id)
          return next
        })
      }} />
      <div class="row header">
        <span>Phase</span>
        <span>Time</span>
        <span>Logged reps</span>
        <span>Weight</span>
        <span>Copy</span>
      </div>
      {#each rows as entry, index (entry.id)}
        {const isRest = $derived(isRestEntry(entry))}
        {const timedWork = $derived(isTimed(entry))}
        {#if !isRest && rows[index - 1]?.roundLabel !== entry.roundLabel && entry.roundLabel}
          <div class="block-heading">
            <span>{entry.roundLabel}
              {#if entry.blockSeconds}
                <small class="block-time">
                  {hasTime(entry) ? formatDuration(recorded(entry) ?? entry.blockSeconds) + ' continuous · Check Done for the planned time or enter seconds.' : 'Skipped'}
                </small>
              {/if}
            </span>
            {#if counted.has(entry.roundLabel)}
              <button type="button" class="ghost confirm" disabled={saving}
                title="Accept the counter values in this block as checked. Correct any misses first."
                onclick={() => confirmCounts(entry)}>Confirm counted reps</button>
            {/if}
            {#if unconfirmed.has(entry.roundLabel)}
              <button type="button" class="ghost confirm" disabled={saving}
                title="Fill empty rows with the reps you completed as planned. Existing counts stay unchanged."
                onclick={() => confirmTargets(entry)}>Confirm remaining reps</button>
            {/if}
          </div>
        {/if}
        {#if isRest}
          <div class="row rest-row tight-rest">
            <div class="rest-inline">
              <span class="rest-chip">
                {entry.type === 'roundRest' ? 'Round rest' : 'Rest'}
              </span>
              {#if entry.durationSeconds}
                <span class="muted small">{displayTime(entry)}</span>
              {/if}
            </div>
          </div>
        {:else if entry.tasks?.length}
          <div class="circuit">
            <strong>{entry.setLabel} · {displayTime(entry)}</strong>
            {#if entry.prescription}
              <span class="target">{targetLabel({tasks:entry.tasks,targetRounds:entry.targetRounds,bells:entry.bells,weight:entry.plannedWeight})}</span>
            {/if}
            <div class="circuit-fields">
              <label>{entry.prescription ? 'Full passes' : 'Full rounds'}
                <input type="number" min="0" max={entry.targetRounds ?? undefined} value={entry.circuit?.rounds ?? ''}
                  disabled={saving} oninput={e => scoreCircuit(entry, { rounds: e.currentTarget.value === '' ? undefined : +e.currentTarget.value })} />
              </label>
              <label>Extra reps
                <input type="number" min="0" value={entry.circuit?.extra ?? ''} disabled={saving}
                  oninput={e => scoreCircuit(entry, { extra: e.currentTarget.value === '' ? undefined : +e.currentTarget.value })} />
              </label>
              {#if entry.prescription && entry.bells}
                <label>Kg per bell
                  <input type="number" step="any" min="0" inputmode="decimal"
                    value={entry.weight == null ? '' : perBell(entry.weight,entry.bells)} disabled={saving}
                    oninput={e => updateWeight(entry.id,e.currentTarget.value === '' ? null : +e.currentTarget.value * entry.bells!)} />
                </label>
              {:else if entry.targetRounds}
                <label>Finish time
                  <input placeholder="m:ss" value={entry.circuit?.finish ?? ''} disabled={saving}
                    oninput={e => scoreCircuit(entry, { finish: e.currentTarget.value })} />
                </label>
              {/if}
            </div>
            {#each entry.tasks as task, i}
              <div class="station">
                <span>{task.label} · {targetLabel(entry.prescription ? {...task, weight:null} : task)}</span>
                {#if task.bells && !entry.prescription}
                  <label>{task.bells} ×
                    <input type="number" step="any" min="0" aria-label={task.label + ' kg per bell'} placeholder="kg"
                      value={entry.circuit?.weights?.[i] ?? ''} disabled={saving}
                      oninput={event => {
                        const weights = [...(entry.circuit?.weights ?? [])]
                        weights[i] = event.currentTarget.value === '' ? null : +event.currentTarget.value
                        scoreCircuit(entry, { weights })
                      }}/>
                  </label>
                {/if}
              </div>
            {/each}
          </div>
        {:else}
          <div class={["row","work-row",{timed:timedWork}]}>
            <div class="phase-meta">
              <strong>{entry.reviewLabel ?? entry.setLabel}</strong>
              {#if detected(entry)}
                <div class="detected">Counter · {entry.loggedReps} reps to review</div>
              {/if}
              {#if entry.plannedReps || entry.plannedWeight}
                <div class="target">Target · {targetLabel({ plannedReps: entry.plannedReps, weight: entry.plannedWeight, bells: entry.bells, side: entry.prescription?.side })}</div>
              {/if}
              {#if entry.durationSeconds && !(entry.blockSeconds && timedWork)}
                <span class="muted mobile-duration">{displayTime(entry)}</span>
              {/if}
            </div>
            {#if entry.blockSeconds && timedWork}
              <label class="input-cell hold-time">
                <span class="field-label">Seconds</span>
                <input type="number" min="1" step="1" inputmode="numeric" aria-label={'Seconds for ' + (entry.reviewLabel ?? entry.setLabel)}
                  disabled={saving || !hasTime(entry)} placeholder={String(entry.durationSeconds)}
                  value={entry.prescription?.performed ? entry.loggedSeconds ?? entry.durationSeconds : ''}
                  oninput={e => logSeconds(entry.id, e.currentTarget.value)} />
              </label>
            {:else}
              <div class="muted type">{displayTime(entry)}</div>
            {/if}
            {#if timedWork}
              <label class="done"><input aria-label={'Completed ' + (entry.reviewLabel ?? entry.setLabel)} type="checkbox" checked={entry.prescription?.performed ?? false}
                disabled={saving || !!entry.blockSeconds && !hasTime(entry)} onchange={event => markTimed(event.currentTarget.checked,entry.id)}/> Done</label>
            {:else}
            <label class="input-cell">
              <span class="field-label">Logged reps</span>
              <input
                type="number"
                min="0"
                step="1"
                inputmode="numeric"
                enterkeyhint="next"
                value={entry.loggedReps ?? ''}
                oninput={(e) => {
                  const value = e.currentTarget.value.trim()
                  updateEntry(entry.id, value === '' ? null : Number(value))
                }}
                placeholder="0"
                aria-label={`Logged reps: ${entry.roundLabel}, ${entry.reviewLabel ?? entry.setLabel}`}
                disabled={saving}
              />
            </label>
            {/if}
            {#if !timedWork || entry.bells}
            <label class="input-cell">
              <span class="field-label">{entry.bells === 2 ? 'Kg per bell' : 'Weight (kg / lb)'}</span>
              <input
                type="number"
                min="0"
                step="0.5"
                inputmode="decimal"
                enterkeyhint="done"
                value={entry.weight == null ? '' : perBell(entry.weight, entry.bells)}
                oninput={(e) => {
                  const value = e.currentTarget.value.trim()
                  updateWeight(entry.id, value === '' ? null : Number(value) * (entry.bells || 1))
                }}
                placeholder={entry.bells === 2 ? 'kg each' : 'kg / lb'}
                aria-label={`Weight: ${entry.roundLabel}, ${entry.setLabel}`}
                disabled={saving}
              />
            </label>
            {/if}
            {#if !timedWork}
            <div class="row-actions">
              {#if !isRest}
                {const targetCount = $derived(countMatchingTargets(entry))}
                {const hasSourceData = $derived(entry.loggedReps !== null || entry.weight !== null)}
                {#if targetCount}
                <button
                  class="ghost small copy-btn"
                  type="button"
                  disabled={saving || !hasSourceData || !targetCount}
                  onclick={() => openCopyConfirm(entry)}
                  title={targetCount ? `Copy to ${targetCount} matching set(s)` : 'Copy to matching sets'}
                >
                  Copy to matching
                </button>
                {/if}
              {/if}
            </div>
            {/if}
          </div>
        {/if}
      {/each}
    </section>

    {#if pendingCopy}
      <div
        class="copy-layer"
        role="button"
        tabindex="0"
        aria-label="Close modal"
        onclick={(e) => e.target === e.currentTarget && (pendingCopy = null)}
        onkeydown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (pendingCopy = null)}
      >
        <div class="copy-modal" role="dialog" aria-modal="true" aria-label="Copy reps and weight" {@attach modal(() => ({ onClose: () => (pendingCopy = null) }))}>
          <h3>Copy reps & weight?</h3>
          <p>
            Copy values from <strong>{pendingCopy.setLabel || 'this set'}</strong> to
            {pendingCopy.targetIds.length} matching set{pendingCopy.targetIds.length === 1 ? '' : 's'}.
          </p>
          <div class="copy-summary">
            <div><span class="label">Reps</span><span>{pendingCopy.copyReps ?? '—'}</span></div>
            <div><span class="label">Weight</span><span>{pendingCopy.copyWeight ?? '—'}</span></div>
          </div>
          <p class="muted small">
            Existing values in those sets will be overwritten where a value is provided above.
          </p>
          <div class="copy-actions">
            <button class="ghost" type="button" onclick={() => (pendingCopy = null)}>Cancel</button>
            <button class="primary" type="button" onclick={applyCopyToMatches}>Confirm copy</button>
          </div>
        </div>
      </div>
    {/if}

    {#if saveError}
      <div class="save-error" role="alert">
        <strong>Session not saved</strong>
        <span>{saveError} Your entries are still here.</span>
      </div>
    {/if}
    <footer>
      {#if localEntries.some(isRestEntry)}
        <label class="done"><input type="checkbox" bind:checked={showBreaks}/>Show rests</label>
      {/if}
      <button class="ghost" type="button" disabled={saving} onclick={handleClose}>Close</button>
      <button class="primary" type="button" disabled={saving || !localEntries.length} onclick={handleSave}>
        {saving ? 'Saving…' : saveError ? 'Retry save' : 'Save session'}
      </button>
    </footer>
  </div>
{/if}

<style>
  .rating, .station, .station label, .circuit-fields { display: flex; align-items: center; gap: .5rem; }
  .rating { font-size: .88rem; margin-left: auto; }
  .rating select, .circuit input {
    border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text-primary);
    border-radius: var(--radius-control); padding: .5rem; font: inherit; max-width: 100%; min-width: 0;
  }
  .detected { font-size:.8rem; color:var(--color-text-secondary); }
  .target { font-size: .82rem; font-weight: 600; color: var(--accent-ink); }
  .circuit { display: grid; gap: .6rem; padding: .85rem; border-block: 1px solid var(--color-border); }
  .circuit-fields label { display: grid; gap: .25rem; font-size: .88rem; flex: 1; min-width: 0; }
  .station { justify-content: space-between; font-size: .87rem; }
  .station input { width: 5rem; }
  .station label { white-space: nowrap; }
  .modal .toolbar { flex-wrap: wrap; }
  .save-hint { margin: 0.25rem 0 0; color: var(--color-text-muted); font-size: 0.9rem; }
  .save-error { flex-shrink: 0; display: grid; gap: 0.2rem; padding: 0.65rem; border: 1px solid var(--color-danger); border-radius: var(--radius-control); font-size: 0.9rem; }
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(5, 9, 20, 0.55);
    backdrop-filter: blur(6px);
    z-index: 180;
  }
  .modal {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(900px, 94vw);
    max-height: calc(100dvh - 2rem);
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    padding: 1rem;
    z-index: 181;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  header, footer, .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  h2 {
    margin: 0;
    color: var(--color-text-primary);
  }
  .eyebrow {
    margin: 0;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    font-size: 0.75rem;
    color: var(--accent-ink);
  }
  .block-heading .confirm { padding: .18rem .4rem; font-size: .79rem; }
  .block-heading {
    display: flex; gap: .5rem; flex-wrap: wrap; align-items: center; justify-content: space-between;
    font-size: .79rem; color: var(--color-text-secondary); font-weight: 640;
    background: var(--color-surface-3); padding: .42rem .65rem; overflow-wrap: anywhere;
  }
  .mobile-duration { display: none; }
  .block-time { display: block; font-weight: 500; color: var(--color-text-secondary); }
  .hold-time input[type=number] { padding-inline: .25rem; appearance: textfield; }
  .hold-time input::-webkit-inner-spin-button { appearance: none; }
  .done { display: inline-flex; gap: .45rem; align-items: center; font-size: .85rem; white-space: nowrap; }
  footer .done { margin-right: auto; }
  .done input[type=checkbox] { width: 1.05rem; min-height: 0; height: 1.05rem; margin: 0; }
  .table {
    display: flex;
    flex-direction: column;
    gap: 0;
    min-height: 0;
    max-height: 60dvh;
    overscroll-behavior: contain;
    overflow: auto;
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1.7fr) minmax(3.2rem, .45fr) minmax(5rem, .78fr) minmax(5rem, .78fr) minmax(8.7rem, .9fr);
    gap: .55rem;
    align-items: center;
    padding: .42rem .65rem;
    border-bottom: 1px solid var(--color-border-soft);
    font-size: .86rem;
  }
  .timed { min-height: 44px; }
  .rest-row { grid-template-columns: 1fr; padding: .15rem .65rem; }
  .row.header {
    font-weight: 700;
    color: var(--color-text-primary);
    background: transparent;
    border: none;
    padding: .45rem .65rem;
  }
  .muted {
    color: var(--color-text-muted);
    font-size: 0.9rem;
  }
  input {
    width: 100%;
    min-width: 0;
    min-height: 48px;
    border-radius: var(--radius-control);
    border: 1px solid var(--color-border);
    background: var(--color-surface-1);
    color: var(--color-text-primary);
    padding: 0.6rem 0.7rem;
    font-size: 1rem;
  }
  .input-cell {
    min-width: 0;
    display: grid;
    gap: 0.35rem;
  }
  .row-actions {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    align-items: flex-start;
    justify-content: center;
  }
  .rest-inline {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }
  .rest-chip { color: var(--color-text-muted); font-size: .8rem; }
  .phase-meta strong { font-weight: 580; }
  .work-row input[type=number] { min-height: 39px; padding: .45rem .55rem; }
  .row-actions:empty { display: none; }
  button {
    min-height: var(--control-height);
    padding: 0.6rem 0.8rem;
    border-radius: var(--radius-control);
    border: 1px solid var(--color-border);
    background: var(--color-surface-2);
    color: var(--color-text-primary);
    cursor: pointer;
  }
  .ghost {
    background: transparent;
  }
  .primary {
    background: var(--color-accent);
    color: var(--color-on-accent);
    border: none;
  }
  .small {
    padding: 0.4rem 0.6rem;
    font-size: 0.9rem;
  }
  .status {
    color: var(--color-text-muted);
    font-size: 0.9rem;
  }
  .field-label { display: none; }
  .phase-meta { min-width: 0; overflow-wrap: anywhere; }
  header, footer, .toolbar { flex-shrink: 0; }
  button:disabled { opacity: 0.5; cursor: not-allowed; }
  .copy-btn {
    border: 1px dashed var(--color-border);
  }

  .copy-layer {
    position: fixed;
    inset: 0;
    background: rgba(5, 9, 20, 0.5);
    backdrop-filter: blur(4px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 82;
  }
  .copy-modal {
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    padding: 1rem 1.25rem;
    width: min(520px, 92vw);
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    box-shadow: 0 20px 45px rgba(0, 0, 0, 0.35);
  }
  .copy-summary {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
    padding: 0.5rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--color-surface-1) 80%, transparent);
  }
  .copy-summary .label {
    display: block;
    color: var(--color-text-muted);
    font-size: 0.85rem;
  }
  .copy-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  @media (max-width: 640px) {
    .modal {
      inset: 0;
      transform: none;
      width: 100%;
      height: 100dvh;
      max-height: 100dvh;
      border: 0;
      border-radius: 0;
      padding: max(0.75rem, env(safe-area-inset-top)) 0.75rem max(0.75rem, env(safe-area-inset-bottom));
    }
    h2 { font-size: 1.35rem; }
    .table { flex: 1; max-height: none; gap: 0; }
    .row.header { display: none; }
    .work-row { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .55rem; padding: .75rem .4rem; }
    .work-row input[type=number] { min-height: 46px; }
    .mobile-duration { display: inline; margin-left: .55rem; }
    .timed:not(:has(.input-cell)) { display: flex; align-items: center; justify-content: space-between; }
    .modal .toolbar { gap: .35rem; }
    .toolbar button { font-size: .8rem; padding: .4rem; min-height: 38px; }
    .rating { margin-left: 0; }
    footer { flex-wrap: wrap; }
    .done { min-height: 2rem; }
    .row-actions:not(:has(button)) { display: none; }
    .phase-meta { grid-column: 1 / -1; }
    .type { display: none; }
    .field-label { display: block; font-size: 0.85rem; color: var(--color-text-muted); }
    .row-actions { grid-column: 1 / -1; flex-direction: row; align-items: center; flex-wrap: wrap; gap: 0.5rem; }
    .row-actions .small { font-size: 0.85rem; }
    footer { padding-top: 0.65rem; border-top: 1px solid var(--color-border); }
    footer button { min-height: 48px; }
    footer .primary { flex: 1; font-weight: 700; }
    .copy-modal { padding: 1rem; max-height: calc(100dvh - 2rem); overflow: auto; }
  }
</style>
