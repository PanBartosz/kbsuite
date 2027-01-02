<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { mainRoles, dateStamp, type Athlete, type History } from '../model'
  import { analyse, observedEquipment, withEstimates as estimatedProfile } from '../history'
  import { readProfile, readSizes, sizes, checkRules, standard, writeDocument, parseDocument, requestFor } from '../profile'
  import { download, message } from '../client'
  import { roles } from '../prescribe'
  import { clone } from '../edit'
  import BellRack from './BellRack.svelte'
  import MovementList from './MovementList.svelte'
  import RangeReview from './RangeReview.svelte'

  let { initial, history, checkArea, first = false, onSubmit, onCancel, onOpen }: {
    initial: Athlete, history: History, checkArea?:string, first?: boolean,
    onSubmit: (profile: Athlete, keep: boolean) => Promise<void>, onCancel?: () => void, onOpen?: () => void
  } = $props()
  const names: Record<string, string> = { bar: 'Pull-up bar', band: 'Band', wheel: 'Ab wheel' }
  let draft = $state(untrack(() => clone(initial)))
  let singles = $state(untrack(() => initial.singles.join(', ')))
  let pairs = $state(untrack(() => initial.pairs.join(', ')))
  let active = $state(untrack(()=>checkArea && (initial.rules??standard).coaching ? 4 : 0))
  let error = $state('')
  let status = $state('')
  let saving = $state(false)
  let editor = $state('')
  let dirty = $state(false)
  let keep = $state(untrack(() => !!onCancel))
  let upload: HTMLInputElement
  let rules = $derived(draft.rules ?? standard)
  const tabs = $derived(['Equipment', 'Training', 'Exercises', 'Rules', ...(rules.coaching ? ['Mobility'] : [])])
  let progression = $derived(rules.progressions.find(p => p.id === draft.progression))
  let review = $derived.by(() => {
    // A native date input can be empty in the middle of typing. Keep the last valid
    // profile as a preview until the required fields and any new YAML rules agree.
    try {
      if (progression && Number.isFinite(dateStamp(draft.since))) return analyse(draft, requestFor(draft), history)
    } catch { /* Invalid dates are explained on submit. */ }
    return analyse(initial, requestFor(initial), history)
  })
  let observed = $derived(observedEquipment(review, rules))
  let availableKit = $derived([...new Set([...rules.movements.flatMap(m => m.equipment), ...draft.equipment])])
  let bandDrills = $derived(rules.movements.filter(m => m.roles.includes('prep') && m.equipment.includes('band')))
  function preferDrill(id: string, preferred: boolean) {
    draft.preferred = draft.preferred.filter(other => other !== id)
    if (preferred) draft.preferred.push(id)
  }
  let rack = $derived.by(() => {
    try {
      const both = readSizes(pairs)
      return { singles: sizes(readSizes(singles).concat(both)), pairs: both, issue: '' }
    } catch (e) { return { singles: [], pairs: [], issue: message(e) } }
  })

  function move(i: number) {
    if (active === 1 && i !== 1) {
      try { dateStamp(draft.since) } catch { error = 'Select the first date for progression.'; return }
    }
    if (i !== 0 && rack.issue) { active = 0; error = rack.issue; return }
    if (dirty && !applyRules()) return
    active = i
    error = ''
    status = ''
    if (i === 3) editor = writeDocument($state.snapshot(rules))
  }
  function applyRules() {
    try {
      draft.rules = checkRules(parseDocument(editor))
      status = 'Rules verified. Save the profile to apply them.'
      error = ''
      dirty = false
      return true
    } catch (e) { error = message(e); return false }
  }
  function current() {
    if (rack.issue) throw new Error(rack.issue)
    if (dirty && !applyRules()) throw new Error(error)
    return readProfile({ ...clone(draft), singles: rack.singles, pairs: rack.pairs })
  }
  function exportFile(withEstimates = false) {
    try {
      const profile = current()
      download(writeDocument(withEstimates ? estimatedProfile(profile,review) : profile), 'wod-profile.yaml')
    }
    catch (e) { error = message(e) }
  }
  async function importFile(file?: File) {
    if (!file) return
    try {
      if (file.size > 512000) throw new Error('Choose a smaller YAML profile.')
      const profile = readProfile(parseDocument(await file.text()))
      draft = profile
      singles = profile.singles.join(', ')
      pairs = profile.pairs.join(', ')
      dirty = false
      move(0)
      status = 'Profile loaded for review. Save when ready.'
    } catch (e) { error = message(e) }
    finally { upload.value = '' }
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault()
    if (saving) return
    saving = true
    error = ''
    await tick()
    try { await onSubmit(current(), keep) }
    catch (e) { error = message(e) }
    finally { saving = false }
  }
  function useLog() {
    singles = sizes(rack.singles.concat(observed.singles)).join(', ')
    pairs = sizes(rack.pairs.concat(observed.pairs)).join(', ')
    status = 'Added weights from unambiguous records. Remove anything you no longer have.'
  }
</script>

<section class="setup">
  <header class="line apart divider">
    <h1>{first ? 'Set up your WODs' : 'Training profile'}</h1>
    <div class="line">
      {#if onOpen}<button type="button" class="ghost" onclick={onOpen}><i class="ri-folder-open-line" aria-hidden="true"></i>Open WOD</button>{/if}
      <input type="file" accept=".yaml,.yml,.json" hidden bind:this={upload} onchange={e => importFile(e.currentTarget.files?.[0])}/>
      <button type="button" class="ghost" onclick={() => upload.click()}><i class="ri-upload-2-line" aria-hidden="true"></i>Import profile</button>
      <button type="button" class="ghost" onclick={() => exportFile()}><i class="ri-download-2-line" aria-hidden="true"></i>Export</button>
    </div>
  </header>
  <div class="split">
    <aside>
      <div class="nav" role="group" aria-label="Profile sections">
        {#each tabs as tab, i}
          <button type="button" aria-pressed={i === active} onclick={() => move(i)}>
            <span>0{i+1}</span> {tab} <i aria-hidden="true" class="ri-arrow-right-s-line"></i>
          </button>
        {/each}
      </div>
      <div class="aside-note">
        <p class="tagline">Training history</p>
        <strong>{review.sessions || 'No'} {review.sessions === 1 ? 'session' : 'sessions'}</strong>
        <p class="muted">{review.sessions ? review.activeSessions + ' with recognised work. ' + review.rated + ' with session RPE.' : 'Start with your equipment and adjust from your first results.'}</p>
        {#if review.patternOnly}
          <p class="muted">{review.patternOnly} with patterns only. Link ambiguous names under Exercises to use their loads.</p>
        {/if}
        <p class="muted">Only your account uses these settings. Shared plans leave your profile behind.</p>
        {#if review.activeSessions}
          <button type="button" class="link" onclick={() => exportFile(true)}>Export with estimates</button>
          <p class="muted">Include movement counts and working kg to use elsewhere. No session logs.</p>
        {/if}
      </div>
    </aside>
    <form onsubmit={submit}>
      {#if active === 0}
        <div>
          <h2>What can you train with?</h2>
          <p class="muted">Enter the weight of each bell in kg. Leave the rack empty for a bodyweight session.</p>
        </div>
        <div class="rack">
          <BellRack singles={rack.singles} pairs={rack.pairs}/>
          <div class="line apart">
            <span class="tagline">{rack.singles.length} {rack.singles.length === 1 ? 'size' : 'sizes'} · {rack.pairs.length} {rack.pairs.length === 1 ? 'pair' : 'pairs'}</span>
            {#if observed.singles.length}<button class="link" type="button" onclick={useLog}>Use weights from History</button>{/if}
          </div>
        </div>
        <div class="sizes">
          <label class="field">Single bells (kg)
            <input type="text" placeholder="8, 12, 16, 20, 24" bind:value={singles} />
          </label>
          <label class="field">Matching pairs (kg each)
            <input type="text" placeholder="Optional" bind:value={pairs} />
          </label>
        </div>
        <p class="muted help">Lists and ranges work together. For example, 8-20/2 adds 8 through 20 kg in 2 kg steps. You can also use one bell from any pair.</p>
        {#if rack.issue}<p class="error">{rack.issue}</p>{/if}
        {#if availableKit.length}
          <fieldset>
            <legend>Also available</legend>
            <div class="line">
              {#each availableKit as gear}
                <label class="check"><input type="checkbox" value={gear} bind:group={draft.equipment}/>{names[gear] ?? gear}</label>
              {/each}
            </div>
            {#if draft.equipment.includes('band') && bandDrills.length}
              <p>Preferred warm-up drills with a light band</p>
              <div class="line">
                {#each bandDrills as m}
                  <label class="check">
                    <input type="checkbox" checked={draft.preferred.includes(m.id)} disabled={draft.excluded.includes(m.id)}
                      onchange={e => preferDrill(m.id, e.currentTarget.checked)} />
                    {m.name}{draft.excluded.includes(m.id) ? ' (excluded in Exercises)' : ''}
                  </label>
                {/each}
              </div>
              <p class="muted help">The warm-up favours these drills when they match the main lifts. Use Exercises to exclude a drill entirely.</p>
            {/if}
          </fieldset>
        {/if}
        {#if rack.singles.length}
          <div class="sizes">
            <label class="field">Usual working kg
              <input type="number" step="any" min=".1" max="500" placeholder="Leave open" bind:value={draft.defaultKg} />
            </label>
            {#if rack.pairs.length}
              <label class="field">Usual kg per bell in a pair
                <input type="number" step="any" min=".1" max="500" placeholder="Leave open" bind:value={draft.defaultPairKg} />
              </label>
            {/if}
          </div>
          <p class="muted help">Optional fallbacks for lifts without a reference. Fine-tune individual lifts in Exercises.</p>
          {#if rules.movements.some(m => m.loadFrom)}
            <div>
              <label class="check">
                <input type="checkbox" checked={!!draft.variantLoads} onchange={e => draft.variantLoads = e.currentTarget.checked}/>
                Suggest weights for related variations
              </label>
              <p class="muted help">Use a reduced estimate from an explicitly linked lift with the same bell count. Check it during warm-up. Your own working kg for that variation take priority.</p>
            </div>
          {/if}
        {/if}
      {:else if active === 1}
        <div>
          <h2>How are you training?</h2>
          <p class="muted">Set a starting point. You can change today's focus, time and readiness on the training sheet.</p>
        </div>
        <div class="sizes">
          <label class="field">Progression
            <select bind:value={draft.progression}>
              {#each rules.progressions as pr}<option value={pr.id}>{pr.name}</option>{/each}
            </select>
          </label>
          <label class="field">Count training from<input type="date" required bind:value={draft.since}/></label>
        </div>
        {#if progression}
          <div class="progression">
            {#each progression.stages as step}
              <div class={{current: review.stage.name === step.name}}>
                <span>{step.name}</span>
                <small>{step.after} days · RPE {step.effort}</small>
              </div>
            {/each}
          </div>
          <p class="muted help">Stages use days of completed work with effort feedback. Hard days or missed targets can slow progression. {review.successes} qualifying days so far.</p>
        {/if}
        <div class="sizes">
          <label class="field">Usual goal
            <select bind:value={draft.goal}>
              <option value="auto">Adaptive mix</option>
              {#each rules.goals as goal}<option value={goal.id}>{goal.name}</option>{/each}
            </select>
          </label>
          <label class="field">Time limit in minutes
            <input required type="number" min={rules.policy.minMinutes} max={rules.policy.maxMinutes} bind:value={draft.minutes}/>
          </label>
          <label class="field">Scale
            <select bind:value={draft.scale}>
              {#each rules.scales as scale}<option value={scale.id}>{scale.name}</option>{/each}
            </select>
          </label>
          <label class="field">First side in alternating pairs
            <select bind:value={draft.firstSide}><option value="right">Right</option><option value="left">Left</option></select>
          </label>
        </div>
        {#if progression && progression.stages.length>1}
          <div class="sizes">
            <label class="field">Max automatic increase · %
              <input type="number" step="any" min="0" max="100" placeholder={String(rules.policy.maxIncreasePercent)}
                bind:value={draft.maxIncreasePercent}/>
            </label>
            <p class="muted help">Repeat a working weight on {rules.policy.repeatLoadDays} verified {rules.policy.repeatLoadDays===1?'day':'days'} before moving up. A larger jump needs a manual choice. Set 0 to hold the last weight.</p>
          </div>
        {/if}
        {#if rules.coaching}
          {const guide = $derived(rules.coaching)}
          <fieldset>
            <h3>Practice priorities</h3>
            <div class="sizes">
              <label class="field">Priority GS lift
                <select value={draft.priorityLift??''} onchange={e=>draft.priorityLift=e.currentTarget.value||undefined}>
                  <option value="">Follow verified sport work</option>
                  {#each rules.movements.filter(m=>m.roles.includes('sport')) as m}
                    <option value={m.id}>{m.name}</option>
                  {/each}
                </select>
              </label>
              <label class="field">Sessions per week
                <input type="number" min="1" max="7" placeholder={String(guide.sessionsPerWeek)} bind:value={draft.sessionsPerWeek}/>
              </label>
              <label class="field">Mobility focus
                <select value={draft.mobilityArea??''} onchange={e=>draft.mobilityArea=e.currentTarget.value||undefined}>
                  <option value="">Follow the lifts</option>
                  {#each guide.areas as a}<option value={a.id}>{a.name}</option>{/each}
                </select>
              </label>
              <label class="field">Warm-up in minutes
                <input type="number" min="6" max="30" placeholder={'Auto · '+guide.shortWarmupMinutes+'–'+guide.warmupMinutes} bind:value={draft.warmupMinutes}/>
              </label>
              <label class="field">Mobility in minutes
                <input type="number" min="5" max="35" placeholder={'Auto · '+guide.rangeMinutes} bind:value={draft.rangeMinutes}/>
              </label>
              <label class="field">Weekly holds · min per side
                <input type="number" min="1" max="15" step="any" placeholder={String(guide.weeklyHoldSeconds/60)}
                  value={draft.weeklyHoldSeconds ? +(draft.weeklyHoldSeconds/60).toFixed(3) : ''}
                  onchange={e=>draft.weeklyHoldSeconds=e.currentTarget.value ? Math.round(+e.currentTarget.value*60) : undefined}/>
              </label>
            </div>
            <p class="muted help">The priority lift is favoured when your equipment and effort allow. The weekly target covers static holds in your main area. Time in active drills is separate. Leave minutes blank for automatic timing.</p>
          </fieldset>
        {/if}
        <fieldset>
          <div class="line apart">
            <h3>Adaptive mix</h3>
            {#if draft.mix}<button type="button" class="link" onclick={() => draft.mix = undefined}>Use defaults</button>{/if}
          </div>
          <p class="muted help">How often each block should appear across your last {rules.policy.balanceWindow} training sessions. Hybrid WODs count for more than one goal. Choose a specific goal to override the mix.</p>
          <div class="mix">
            {#each mainRoles as role}
              {const fraction = $derived((draft.mix ?? rules.policy.mix)[role])}
              <label class="field">
                <span class="line apart">{role === 'sport' ? 'GS' : roles[role]} <strong>{Math.round(fraction * 100)}%</strong></span>
                <input type="range" min="0" max="100" step="5" aria-label={roles[role] + ' frequency'}
                  value={fraction * 100} oninput={e => draft.mix = { ...(draft.mix ?? rules.policy.mix), [role]:+e.currentTarget.value / 100 }}/>
              </label>
            {/each}
          </div>
        </fieldset>
        <label class="field">
          <span class="line apart">Movement selection <strong>{Math.round((draft.exploration ?? rules.policy.exploration) * 100)} / 100</strong></span>
          <input type="range" min="0" max="100" step="5" aria-label="Explore unfamiliar movements"
            value={(draft.exploration ?? rules.policy.exploration) * 100} oninput={e => draft.exploration = +e.currentTarget.value / 100}/>
          <span class="line apart muted"><span>Familiar</span><span>Explore new exercises</span></span>
        </label>
      {:else if active === 2}
        <MovementList bind:draft {rules} history={review} />
      {:else if active === 4 && rules.coaching}
        <RangeReview bind:checks={draft.rangeChecks} guide={{...rules.coaching,weeklyHoldSeconds:draft.weeklyHoldSeconds??rules.coaching.weeklyHoldSeconds}}
          {review} initial={checkArea??draft.mobilityArea}/>
      {:else}
        <div>
          <h2>Programming rules</h2>
          <p class="muted">Edit the entire library in YAML, including goals, time shares, formats, selection weights and progression thresholds. Changes apply to this profile only.</p>
        </div>
        <div class="line apart">
          <span class="muted">{rules.movements.length} exercises · {rules.formats.length} formats · {rules.goals.length} goals</span>
          <button class="ghost" type="button" onclick={() => download(editor, 'wod-rules.yaml')}>Export rules</button>
        </div>
        <textarea bind:value={editor} class="code" spellcheck="false" aria-label="Programming rules YAML" oninput={() => dirty = true}></textarea>
        <div class="line">
          <button class="ghost" type="button" onclick={applyRules}>Validate rules</button>
          <button type="button" onclick={() => { editor = writeDocument($state.snapshot(rules)); dirty = false; error = '' }}>Discard text edits</button>
          <button type="button" onclick={() => {editor = writeDocument(standard); dirty = true}}>Load standard rules</button>
        </div>
      {/if}
      {#if error}<p class="error callout" role="alert">{error}</p>{/if}
      {#if status}<p class="muted" role="status">{status}</p>{/if}
      {#if onCancel}
        <label class="check"><input type="checkbox" bind:checked={keep}/>Keep the current WOD and my edits</label>
      {/if}
      <footer class="line apart">
        <div class="line">
          {#if onCancel}<button class="ghost" type="button" onclick={onCancel} disabled={saving}>Cancel</button>{/if}
          {#if active > 0}<button type="button" onclick={() => move(active-1)}>Back</button>{/if}
        </div>
        <div class="line">
          {#if active < 2}
            <button type="button" class={first && active === 0 ? 'primary' : 'ghost'} onclick={() => move(active+1)}>
              {active ? 'Choose exercises' : 'Training settings'} <i class="ri-arrow-right-line" aria-hidden="true"></i>
            </button>
          {/if}
          <button type="submit" class={first && active === 0 ? 'ghost' : 'primary'} disabled={saving || !!rack.issue}>
            {saving ? 'Saving…' : onCancel && !keep ? 'Save & rebuild' : first && !onCancel ? 'Build my WOD' : 'Save profile'}
          </button>
        </div>
      </footer>
    </form>
  </div>
</section>

<style>
  .mix { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(12rem,100%),1fr)); gap: .8rem 1.25rem; }
  .setup { max-width: 71rem; width: 100%; margin: .25rem auto; }
  h1 { font-size: clamp(1.75rem, 3vw, 2.45rem); letter-spacing: -.05em; }
  .split { display: grid; grid-template-columns: minmax(12rem, 15rem) minmax(0, 1fr); margin-top: 1.8rem; }
  aside { padding-right: 1.65rem; }
  .nav { display: grid; gap: .25rem; }
  .nav button {
    justify-content: flex-start; gap: .95rem; font-size: .96rem; border-radius: 0; border-left-width: 2px;
    min-height: 3rem; padding-inline: .85rem .5rem;
  }
  .nav i { margin-left: auto; opacity: 0; }
  .nav [aria-pressed=true] {
    background: var(--wod-wash); border-left-color: var(--accent-ink); color: var(--accent-ink); font-weight: 650;
  }
  .nav [aria-pressed=true] i { opacity: 1; }
  .nav span { font-family: var(--font-display); color: var(--wod-quiet); font-size: .8rem; }
  .aside-note { padding-top: 1.55rem; margin-top: 1.55rem; border-top: 1px solid var(--wod-line); }
  .aside-note strong { display: block; font-family: var(--font-display); font-size: 1.48rem; margin-top: .5rem; }
  .aside-note p + p { margin-top: 1rem; }
  form {
    border-left: 1px solid var(--wod-line); padding: .3rem 0 0 clamp(1.5rem,4vw,3.8rem);
    display: flex; flex-direction: column; min-width: 0; gap: 1.05rem;
  }
  h2 + p { margin-top: .5rem; font-size: .9rem; }
  .rack { --wod-paper: var(--color-bg); margin-block: .1rem; }
  .rack .line { min-height: 1.5rem; }
  .rack .link { min-height: 1.5rem; }
  .sizes { display: grid; grid-template-columns: 1.15fr 1fr; gap: 1.1rem; }
  .help { margin-top: -.5rem; }
  fieldset { border: 0; padding: 0; margin: 0; }
  legend { color: var(--color-text-secondary); font-weight: 600; padding: 0; font-size: .825rem; }
  .check { margin-right: 1rem; }
  .progression { display: grid; grid-template-columns: repeat(auto-fit,minmax(7rem,1fr)); gap: .3rem; }
  .progression div { border-top: 4px solid var(--wod-line); padding-top: .5rem; display: grid; font-size: .79rem; }
  .progression .current { border-color: var(--accent-ink); color: var(--accent-ink); font-weight: 650; }
  .progression small { font-size: .73rem; font-weight: 475; }
  footer { margin-top: .5rem; padding-top: 1rem; border-top: 1px solid var(--wod-line); }
  @media (max-width: 940px) {
    .split { grid-template-columns: minmax(0, 1fr); margin-top: .7rem; }
    aside { padding: 0; }
    .aside-note, .nav i, .nav span { display: none; }
    .nav { display: flex; overflow-x:auto; justify-content: space-between; border-bottom: 1px solid var(--wod-line); gap: 0; }
    .nav button { flex: 1 1 0; font-size: .8rem; padding: .4rem; justify-content: center; border: 0; border-bottom: 2px solid transparent; }
    .nav [aria-pressed=true] { border-color: var(--accent-ink); background: transparent; }
    form { border: 0; padding: 1.25rem 0 0; }
  }
  @media (max-width: 590px) {
    .setup { margin-top: 0; }
    header .line { gap: .35rem; }
    header .ghost { padding-inline: .55rem; font-size: .82rem; }
    header .ghost i { display: none; }
    .sizes { grid-template-columns: minmax(0,1fr); gap: .8rem; }
    .nav button { font-size: .76rem; padding: .35rem .2rem; min-width:max-content; }
    footer.line { flex-wrap: wrap-reverse; }
    footer .line:last-child { flex: auto; justify-content: flex-end; }
  }
</style>
