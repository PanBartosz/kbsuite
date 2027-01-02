<script lang="ts">
  import { onMount, tick } from 'svelte'
  import ActionMenu from '$lib/components/ActionMenu.svelte'
  import SharePlanModal from '$lib/components/SharePlanModal.svelte'
  import { publishSheet } from '$lib/wod/publish'
  import { validateWorkout } from '$lib/timer/lib/validateWorkout'
  import { stageWorkout } from '$lib/timer/lib/sessionPlan'
  import { withoutLoads } from '$lib/timer/lib/workoutLoads'
  import { clock, dateStamp, localDate, type Athlete, type Block, type History, type Request, type Role, type Sheet } from '$lib/wod/model'
  import { blankProfile, requestFor, writeDocument, readProfile, standard } from '$lib/wod/profile'
  import { createContextBuilder, roles } from '$lib/wod/prescribe'
  import { sessionProfile } from '$lib/wod/portable'
  import { generate } from '$lib/wod/generate'
  import { ExtraTimeNeeded, clone, followMain, previewAddition, mobilityOptions, refitFlow, reopen, reroll, scaleSheet, ownLoads } from '$lib/wod/edit'
  import { checkSheet, compile, sheetSeconds, titleFor, type WodPlan } from '$lib/wod/plan'
  import {
    getProfile, saveProfile, loadHistory, loadPlan, loadLibrary, loadCompleted, message, download,
    saveToPlan, saveToLibrary, draftFor, rememberDraft, updateDefaults, type Draft, type Identity, type SavedPlan
  } from '$lib/wod/client'
  import ProfileEditor from '$lib/wod/ui/ProfileEditor.svelte'
  import MatchClock from './MatchClock.svelte'
  import OpenWorkout from './OpenWorkout.svelte'
  import { importedPlan } from '../import'
  import Brief from '$lib/wod/ui/Brief.svelte'
  import BlockEditor from '$lib/wod/ui/BlockEditor.svelte'
  import Ribbon from '$lib/wod/ui/Ribbon.svelte'
  import Reasoning from '$lib/wod/ui/Reasoning.svelte'
  import '$lib/wod/ui/wod.css'

  let { search }: { search: string } = $props()
  const context = createContextBuilder()
  // A plan, history item or library template has its own source. Never replace
  // the tab's personal draft merely because somebody shared a plan.
  let standalone = $state(false)
  let separateDay = $state('')
  let disposed = false
  let athlete: Athlete = $state.raw(blankProfile())
  let identity: Identity = $state.raw({ userId: '', revision: 0 })
  let history: History = $state.raw({ completed: [], planned: [], now: 0 })
  let current = $state.raw<Draft | null>(null)
  let original: WodPlan | undefined = $state.raw()
  let planned = $state.raw<SavedPlan>()
  let day = $state('')
  let initialized = $state(false)
  let editing = $state(false)
  let checkArea = $state<string>()
  let busy = $state(false)
  let error = $state('')
  let extension = $state<{minutes:number,scale:string}>()
  let notice = $state('')
  let refreshAvailable = $state(false)
  let pendingRequest: Request | undefined
  let confirmation = $state('')
  let confirmationTimer: ReturnType<typeof setTimeout> | undefined
  function confirmAction(text: string) {
    clearTimeout(confirmationTimer)
    confirmation = text
    confirmationTimer = setTimeout(() => confirmation = '', 2000)
  }
  let view = $state('Session')
  let share = $state(false)
  let matching = $state(false)
  let opening = $state(false)
  let strip = $state(false)
  let keepClock = $state(false)
  let addRole = $state<Role>('support')
  let undo: Draft[] = $state.raw([])
  let redo: Draft[] = $state.raw([])
  let beforeScale: Draft | null = null
  let librarySource = $state('')
  let libraryId = $state('')
  let sourceWhenSaved = $state('')
  let activeDay = $derived(current?.request.day || day)
  let shared = $state.raw<Athlete>()
  let session = $derived(shared ?? athlete)
  let rules = $derived(session.rules ?? standard)
  let ctx = $derived(current && context(session, current.request, history))
  let sheet = $derived(current?.sheet)
  let plan = $derived(sheet && compile(sheet, rules))
  let source = $derived(plan ? writeDocument(plan) : '')
  let yamlText = $derived(strip && source ? withoutLoads(source).source : source)
  let duration = $derived(sheet && ctx ? sheetSeconds(sheet,ctx) : 0)
  const addition = $derived.by(()=>{
    if (!ctx || !sheet || sheet.blocks.length>=12) return
    try { return previewAddition(ctx,sheet,addRole,keepClock) }
    catch(e) { return {error:message(e)} }
  })
  const extraRange = $derived(standalone && !shared && sheet && ctx ? mobilityOptions(ctx,sheet) : undefined)
  let plannedTime = $derived(planned && localDate(planned.planned_for) === activeDay ? planned.planned_for :
    new Date(activeDay + 'T12:00:00').getTime())
  let sameDay = $derived(planned && localDate(planned.planned_for) === activeDay)
  let saved = $derived(!!planned && sourceWhenSaved === source && planned.planned_for === plannedTime)
  let inLibrary = $derived(!!libraryId && librarySource === source)
  const latest = (h: History) => h.completedRevision ?? [h.completed.length, h.completed[0]?.id, h.completed[0]?.rpe].join('/')
  let dates = new Map<string, History>()

  async function reloadHistory(date: string) {
    dateStamp(date)
    const result = await loadHistory(date, identity, planned?.id)
    // Keep an undo stack of sheets, not thirty copies of a full training history.
    if (!dates.has(date) && dates.size >= 3) dates.delete(dates.keys().next().value!)
    dates.set(date, result)
    return result
  }

  function publish(draft: Draft, clear = false, store = true) {
    const {sheet:checked} = publishSheet(draft.sheet, rules)
    if (clear) { undo = []; redo = [] }
    else if (current) { undo = [...undo.slice(-29),current]; redo = [] }
    refreshAvailable = false
    pendingRequest = undefined
    current = { request: draft.request, sheet: checked }
    extension = undefined
    error = ''
    notice = ''
    if (store && standalone && !shared && !disposed) rememberDraft(identity, current, latest(history), athlete)
  }

  function dismissNotice() {
    if (refreshAvailable && current) rememberDraft(identity,current,latest(history),athlete)
    pendingRequest = undefined
    refreshAvailable = false
    notice = ''
  }

  function startSheet(allowDraft = false) {
    const viewProfile = sessionProfile(athlete, original)
    shared = viewProfile === athlete ? undefined : viewProfile
    const request = requestFor(athlete, day)
    const c = context(session, request, history)
    if (original) {
      const loaded = reopen(original, c)
      request.goal = loaded.goal
      keepClock = true
      request.minutes = Math.min(rules.policy.maxMinutes, Math.max(request.minutes, Math.ceil(sheetSeconds(loaded, c) / 60)))
      publish({ sheet: loaded, request }, true)
      sourceWhenSaved = writeDocument(original)
      original = undefined
      notice = shared ? 'This WOD includes custom definitions for this draft only. Check the movements and choose your own weights.' :
        'Loaded a saved session. Use your own weights or scale it before training.'
      return
    }
    const last = allowDraft && draftFor(identity, athlete, day, latest(history))
    if (last) {
      try {
        context(session,last.draft.request,history)
        publish(last.draft,true,false)
        // Navigation is not consent to change a carefully edited session.
        if (last.legacy || last.outdated || last.updated) {
          refreshAvailable = true
          pendingRequest = last.updated
          notice = (last.updated ? 'Profile settings changed since you edited this session.' :
            last.legacy ? 'Updated warm-up and mobility programming is available.' :
            'Training results changed in History.') + ' Your draft is unchanged.'
        }
        return
      } catch { /* A draft incompatible with this library needs a fresh sheet. */ }
    }
    try {
      publish({ request, sheet: generate(c) }, true, !last)
      if (last) notice = 'The previous draft uses settings that are no longer available. A new session is shown for review.'
    }
    catch (e) {
      if (request.goal === 'auto') throw e
      const next = { ...request, goal: 'auto' }
      publish({ request: next, sheet: generate(context(session, next, history)) }, true)
      notice = 'The default goal did not fit. An adaptive mix is shown for review.'
    }
  }

  async function initialize() {
    error = ''
    try {
      const query = new URLSearchParams(search)
      standalone = !['planned','completed','workout','imported'].some(key => query.has(key))
      day = query.get('day') || localDate()
      dateStamp(day)
      const loaded = await getProfile()
      identity = loaded.identity
      athlete = loaded.profile ?? blankProfile()
      const id = query.get('planned')
      if (id) {
        planned = await loadPlan(id)
        original = planned.plan_json
        day = localDate(planned.planned_for)
      } else if (query.get('completed')) original = await loadCompleted(query.get('completed')!)
      else if (query.get('workout')) original = await loadLibrary(query.get('workout')!)
      else if (query.has('imported')) original = importedPlan(query.get('imported')!,identity.userId)
      history = await reloadHistory(day)
      if (!loaded.profile && !original) editing = true
      else if (!disposed && standalone && query.has('practice')) {
        const owner = draftFor(identity,athlete,day,latest(history))
        if (!owner) throw new Error('The original WOD is no longer available in this tab.')
        const base = context(athlete,owner.draft.request,history)
        const request = mobilityOptions(base,checkSheet(owner.draft.sheet,base.rules))?.practice
        if (!request) throw new Error('Check the original WOD and your mobility settings.')
        standalone=false
        separateDay=day
        publish({request,sheet:generate(context(athlete,request,history))},true,false)
        notice='Separate mobility WOD. Change the date here or add it to Planner as a second session. Your original draft is unchanged.'
      } else if (!disposed) startSheet(standalone)
    } catch (e) { error = message(e) }
    finally { initialized = true }
  }
  onMount(() => {
    void initialize()
    const checkProfile=async()=>{
      if(!initialized || busy || disposed)return
      try {
        const {identity:latest}=await getProfile()
        if(!disposed && (latest.userId!==identity.userId || latest.revision!==identity.revision))
          notice='Training profile changed. Your draft is unchanged. Reload to review the new profile.'
      } catch { /* the local draft is still usable offline */ }
    }
    window.addEventListener('focus',checkProfile)
    return () => { window.removeEventListener('focus',checkProfile); disposed = true; clearTimeout(confirmationTimer) }
  })

  async function applyProfile(profile: Athlete, keep: boolean) {
    const clean = readProfile(profile)
    const checkOnly = !!(keep && current && JSON.stringify({...clean,rangeChecks:undefined}) === JSON.stringify({...athlete,rangeChecks:undefined}))
    const sameRules = athlete.rules === clean.rules || JSON.stringify(athlete.rules)===JSON.stringify(clean.rules)
    const request = checkOnly ? {...current!.request} : keep && current && sameRules ?
      updateDefaults(current.request,requestFor(athlete,activeDay),clean) : requestFor(clean,activeDay,current?.request.seed)
    let sheet: Sheet
    let info = ''
    const viewProfile = keep ? sessionProfile(clean, plan ?? undefined) : clean
    const c = context(viewProfile, request, history)
    if (keep && current) {
      if (!checkOnly) {
        if (request.goal!=='auto' && !c.rules.goals.some(g=>g.id===request.goal)) request.goal = current.sheet.goal
        request.minutes = Math.max(request.minutes, Math.min(c.rules.policy.maxMinutes, current.request.minutes))
      }
      sheet = checkSheet(current.sheet, c.rules)
      info = checkOnly ? 'Profile saved. Your current session is unchanged.' : 'Profile saved. Your blocks are unchanged. Apply your new weights from Save & share.'
    } else {
      try { sheet = generate(c) }
      catch (e) {
        if (request.goal === 'auto') throw e
        request.goal = 'auto'
        sheet = generate(context(clean, request, history))
        info = 'The default goal did not fit. An adaptive mix is shown for review.'
      }
    }
    // Validate the entire candidate before committing preferences. A bad rule must not
    // displace the current session or the last working profile.
    if (!validateWorkout(compile(sheet, c.rules))) throw new Error('Review your profile and the timer settings.')
    const result = await saveProfile(identity, clean)
    identity = { ...identity, revision: result.revision }
    athlete = clean
    shared = viewProfile === clean ? undefined : viewProfile
    beforeScale = null
    if (!keep) keepClock = false
    publish({ request, sheet }, true)
    notice = info
    if (!info && !disposed) confirmAction('Profile saved.')
    editing = false
    view = checkOnly && checkArea ? 'Why this session' : 'Session'
    checkArea = undefined
    window.scrollTo({ top: 0 })
  }

  async function rebuild() {
    await change({},pendingRequest)
    if (!error) notice = 'Updated the session. Undo restores your previous draft.'
  }

  async function change(patch: Partial<Request>, updated?:Request) {
    if (!current || !ctx || busy) return
    extension = undefined
    const next = { ...(updated ?? current.request), ...patch }
    // A named stretch and an area in another region cannot both be primary.
    // The user's most recent focus takes precedence.
    const area = ctx.movements.get(next.focus)?.range?.area
    if (area && 'mobilityArea' in patch && area !== next.mobilityArea) next.focus=''
    else if (area && patch.focus) next.mobilityArea=area
    const priorHistory = history
    const prior = current
    try {
      if (next.day !== current.request.day) {
        busy = true
        history = await reloadHistory(next.day)
      }
      const c = context(session, next, history)
      let result: Sheet
      if (patch.scale) {
        beforeScale ??= prior
        const base = context(session, beforeScale.request, history)
        result = beforeScale.request.scale === next.scale ? beforeScale.sheet : scaleSheet(c, beforeScale.sheet, base, keepClock)
      } else {
        beforeScale = null
        const resize = 'warmupMinutes' in patch ? 'prep' :
          'rangeMinutes' in patch || 'mobilityArea' in patch ? 'mobility' : undefined
        result = resize ? refitFlow(c,prior.sheet,resize) : generate(c,prior.sheet)
        if (result.goal === prior.sheet.goal && prior.sheet.title !== titleFor(prior.sheet.goal, prior.sheet.blocks, c)) {
          result.title = prior.sheet.title
        }
      }
      publish({ request: next, sheet: result })
      if (patch.scale && current.sheet.blocks.some(b => b.locked)) notice = 'Only unlocked blocks were scaled.'
      if (patch.day && planned && !sameDay) notice = 'Saving on a different day will create a new plan. The original will stay in Planner.'
    } catch (e) {
      history = priorHistory
      error = message(e)
      if (e instanceof ExtraTimeNeeded && patch.scale) extension = { minutes:e.minutes,scale:patch.scale }
    }
    finally { busy = false }
  }

  function edit(update: (value: Sheet) => Sheet, sync = true) {
    if (!current || busy) return
    try {
      const edited = update(clone(current.sheet))
      const sheet = sync && ctx && edited !== current.sheet ? followMain(ctx,current.sheet,edited,keepClock) : edited
      if (ctx && current.sheet.title === titleFor(current.sheet.goal, current.sheet.blocks, ctx)
        && current.sheet.title === sheet.title) sheet.title = titleFor(sheet.goal, sheet.blocks, ctx)
      publish({ request: current.request, sheet })
      beforeScale = null
    } catch (e) { error = message(e) }
  }
  function block(index: number, b: Block) {
    edit(sheet => {
      sheet.blocks[index] = b
      return sheet
    })
  }
  function shuffleOne(index: number) {
    if (!current) return
    const request = { ...current.request, seed: current.request.seed + 1 }
    try {
      const c = context(session, request, history)
      const sheet = reroll(c, current.sheet, index,keepClock)
      if (sheet.title === titleFor(sheet.goal, current.sheet.blocks, c)) sheet.title = titleFor(sheet.goal, sheet.blocks, c)
      publish({ request, sheet })
      beforeScale = null
    } catch (e) { error = message(e) }
  }
  function move(i: number, shift: number) {
    edit(sheet => {
      const [item] = sheet.blocks.splice(i, 1)
      sheet.blocks.splice(i + shift, 0, item)
      return sheet
    })
  }
  function addBlock() {
    const option=addition
    if (!current || !option) return
    if ('error' in option) { error=option.error; return }
    const previous=current.sheet
    edit(()=>clone(option.sheet),false)
    if (current.sheet.blocks.length>previous.blocks.length) scrollBlock(option.index)
  }
  async function travel(back: boolean) {
    const next = (back ? undo : redo).at(-1)
    if (!current || !next || busy) return
    try {
      busy = true
      const past = dates.get(next.request.day) ?? await reloadHistory(next.request.day)
      history = past.omitPlan === planned?.id ? past : { ...past, omitPlan: planned?.id }
    } catch (e) { error = message(e); return }
    finally { busy = false }
    if (back) { undo = undo.slice(0,-1); redo = [...redo, current] }
    else { redo = redo.slice(0,-1); undo = [...undo, current] }
    current = next
    extension = undefined
    beforeScale = null
    error = ''
    notice = ''
    if (standalone && !shared && !disposed) rememberDraft(identity, next, latest(history), athlete)
  }
  async function act(work: () => Promise<void>) {
    if (busy) return
    busy = true
    error = ''
    try { await work() } catch (e) { error = message(e) }
    finally { busy = false }
  }
  async function toPlanner(copy = false) {
    if (!sheet || !plan) return
    if (!copy && saved) return
    const value = source
    const result = await saveToPlan(identity, sheet, value, plannedTime, copy || !sameDay ? undefined : planned)
    planned = result
    sourceWhenSaved = value
    history = { ...history, omitPlan: planned.id }
    dates.set(activeDay, history)
    notice = 'Saved to Planner. You can start or share this version.'
  }
  function start(route: string) {
    try {
      const query = saved && planned ? 'planned=' + encodeURIComponent(planned.id)
        : sameDay && planned ? 'wod=' + stageWorkout(source,planned.id,identity.userId)
        : inLibrary ? 'workout=' + encodeURIComponent(libraryId) : 'wod=' + stageWorkout(source,undefined,identity.userId)
      window.location.href = route + '?' + query
    } catch { error = 'Session storage is unavailable. Save to Planner or Workouts before starting.' }
  }
  async function toLibrary() {
    if (!sheet || !plan || inLibrary) return
    const value = source
    libraryId = await saveToLibrary(identity, plan, value)
    librarySource = value
    notice = 'Saved to Workouts.'
  }
  async function copyYaml() {
    try { await navigator.clipboard.writeText(yamlText); if (!disposed) confirmAction('YAML copied.') }
    catch { error = 'Clipboard unavailable. Select the YAML or download the file.' }
  }
  function applyMatch(result: Sheet) {
    matching = false
    edit(() => result,false)
    if (!error) {
      keepClock = true
      view = 'Session'
      notice = 'Profile applied to this draft. All intervals and breaks are unchanged.'
    }
  }
  function ownWeights() {
    if (!ctx) return
    const c = ctx
    edit(s => ownLoads(c, s),false)
    if (!error) notice = 'Updated unlocked weights and kept the clock. Unavailable or unknown weights are open.'
  }
  function addMobility() {
    if (!extraRange?.together || busy) return
    try {
      publish(extraRange.together)
      beforeScale=null
      scrollBlock(sheet!.blocks.length-1)
    } catch (e) { error=message(e) }
  }
  function toggleClock(value: boolean) {
    if (extension) { extension = undefined; error = '' }
    keepClock = value
    beforeScale = null
  }
  async function scrollBlock(i: number) {
    await tick()
    document.getElementById('wod-' + i)?.scrollIntoView({ block: 'start' })
  }
</script>

<svelte:head>
  <title>WOD builder · KB Suite</title>
</svelte:head>

<div class="wod-page">
  <span class="announcement" role="status">{confirmation}</span>
  {#if !initialized}
    <h1>WOD builder</h1>
    <p role="status">Reading training history and nearby plans…</p>
  {:else if editing}
    <ProfileEditor initial={athlete} {history} {checkArea} first={!identity.revision}
      onOpen={!current ? () => opening = true : undefined}
      onCancel={current ? () => {editing = false; checkArea=undefined} : undefined} onSubmit={applyProfile} />
  {:else if current && ctx && sheet && plan}
    <header class="top line apart divider">
      {#if separateDay}
        <div><a class="link" href={'/wod?day='+separateDay}>← Back to original WOD</a><h1>WOD builder</h1></div>
      {:else}
        <h1>WOD builder</h1>
      {/if}
      <div class="line actions">
        <button class="ghost" disabled={busy} onclick={() => editing = true} aria-label="Profile">
          {#if confirmation === 'Profile saved.'}
            <i class="ri-check-line done" aria-hidden="true"></i>Saved
          {:else}
            <i class="ri-user-settings-line" aria-hidden="true"></i>Profile
          {/if}
        </button>
        <ActionMenu label="Save & share">
          <button onclick={() => act(toLibrary)} disabled={busy || inLibrary}>Save to Workouts</button>
          <button onclick={() => act(async () => { await toPlanner(); share = true })} disabled={busy}>
            {saved ? 'Share planned WOD' : 'Save to Planner & share'}
          </button>
          {#if sameDay}<button onclick={() => act(() => toPlanner(true))} disabled={busy}>Save as separate plan</button>{/if}
          <button onclick={() => { view = 'YAML'; strip = true }}>YAML without weights</button>
          <button onclick={() => matching = true} disabled={busy}>Match my profile</button>
          <button onclick={ownWeights} disabled={busy}>Use my profile weights</button>
          <button onclick={() => opening = true} disabled={busy}>Open WOD</button>
        </ActionMenu>
        {#if saved}
          <a class="action ghost" href={'/plan?day=' + activeDay}><i class="ri-calendar-check-line" aria-hidden="true"></i>In Planner</a>
        {:else}
          <button class="ghost add" onclick={() => act(() => toPlanner())} disabled={busy} aria-label={sameDay ? 'Update plan' : 'Add to Planner'}>
            <i class="ri-calendar-line" aria-hidden="true"></i>
            {#if sameDay}Update plan{:else}<span class="long">Add to Planner</span><span class="short">Plan</span>{/if}
          </button>
        {/if}
        <ActionMenu label="Start" icon="ri-play-fill" context="WOD">
          {#if sameDay && !saved}
            <p class="muted launch-note">Start this version once. The result will link to the original plan.</p>
          {/if}
          <button disabled={busy} onclick={() => start('/timer')}><i class="ri-timer-line" aria-hidden="true"></i>Timer</button>
          <button disabled={busy} onclick={() => start('/big-picture')}><i class="ri-camera-line" aria-hidden="true"></i>Big Picture</button>
        </ActionMenu>
      </div>
    </header>
    {#if error}
      <div class="callout error" role="alert">
        <i class="ri-error-warning-line" aria-hidden="true"></i><span>{error}</span>
        {#if extension}
          <button class="ghost" onclick={() => extension && change(extension)}>Extend to {extension.minutes} min</button>
        {/if}
        <button class="icon" aria-label="Dismiss error" onclick={() => error = ''}><i class="ri-close-line" aria-hidden="true"></i></button>
      </div>
    {:else if notice}
      <div class="callout" role="status"><i class="ri-information-line" aria-hidden="true"></i><span>{notice}</span>
        {#if refreshAvailable}
          <button class="ghost fit" disabled={busy} onclick={rebuild}>Rebuild with updates</button>
        {:else if !standalone && !separateDay}
          <button class="ghost fit" disabled={busy} onclick={() => identity.revision ? matching = true : editing = true}>
            {identity.revision ? 'Match my profile' : 'Set up profile'}
          </button>
        {/if}
        <button class="icon" aria-label="Dismiss message" onclick={dismissNotice}><i class="ri-close-line" aria-hidden="true"></i></button>
      </div>
    {/if}
    <div class="workspace" aria-busy={busy}>
      <Brief {ctx} {keepClock} onClock={toggleClock} onProfile={() => editing = true} onChange={change} onNew={() => change({seed: current!.request.seed + 1})}/>
      <div class="training">
        <div class="line apart tabs">
          <div class="line views" role="group" aria-label="WOD view">
            {#each ['Session','Why this session','YAML'] as choice}
              <button aria-pressed={view === choice} onclick={() => view = choice}>{choice}</button>
            {/each}
          </div>
          <div class="line history">
            <button aria-label="Undo" title="Undo" class="icon" disabled={busy || !undo.length} onclick={() => travel(true)}><i class="ri-arrow-go-back-line" aria-hidden="true"></i></button>
            <button aria-label="Redo" title="Redo" class="icon" disabled={busy || !redo.length} onclick={() => travel(false)}><i class="ri-arrow-go-forward-line" aria-hidden="true"></i></button>
            <button aria-label="Another variation" class="icon mobile" onclick={() => change({seed: current!.request.seed + 1})}><i class="ri-shuffle-line" aria-hidden="true"></i></button>
          </div>
        </div>
        <div class="title-row">
          <div>
            <div class="title" data-title={sheet.title}>
              <textarea rows="1" value={sheet.title} maxlength="120" aria-label="Workout title"
                oninput={e => e.currentTarget.parentElement!.dataset.title = e.currentTarget.value}
                onkeydown={e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.currentTarget.blur() } }}
                onchange={e => {
                  const title = e.currentTarget.value.replace(/[\n\r]+/g,' ').trim()
                  if (title && title !== sheet!.title) edit(s => ({ ...s, title }))
                  e.currentTarget.value = sheet!.title
                  e.currentTarget.parentElement!.dataset.title = sheet!.title
                }}></textarea>
            </div>
            <p class="muted">{#if sheet.customOrder}<strong>Custom order</strong>{' · '}{:else if current.request.goal === 'auto'}<strong>{rules.goals.find(g => g.id === sheet?.goal)?.name}</strong>{' · '}{/if}{plan.description}</p>
          </div>
          <div class="total">
            <strong title="Total time">{clock(duration)}</strong>
            <span>RPE {sheet.effort} · {sheet.blocks.length} blocks</span>
          </div>
        </div>
        {#if duration > ctx.seconds}
          <p class="alert-note" role="status">Manual edits exceed your limit by {clock(duration - ctx.seconds)}. Adjust the timing or raise the limit.</p>
        {/if}
        {#if view === 'Session'}
          <Ribbon {plan} onSelect={scrollBlock}/>
          {#each sheet.blocks as b, index}
            <BlockEditor block={b} {index} {ctx} {sheet}
              onChange={next => block(index, next)} onDelete={() => edit(s => {s.blocks.splice(index, 1); return s})}
              onMove={shift => move(index, shift)} onReroll={() => shuffleOne(index)} onAlert={msg => error = msg}/>
          {/each}
          {#if extraRange && (extraRange.together || extraRange.practice)}
            <div class="range-option line apart">
              <div><strong>Mobility · {extraRange.area.name}</strong>
                <p class="muted">{extraRange.total>ctx.seconds?'This block needs '+clock(extraRange.total-ctx.seconds)+' beyond your limit.':'There is no mobility block in this draft.'} Keep the work and rest as planned.</p>
              </div>
              <div class="line">
                {#if extraRange.together}
                  <button class="ghost" disabled={busy} onclick={addMobility}>Add · {clock(extraRange.total)} total</button>
                {/if}
                {#if extraRange.practice}
                  <a class="link" href={'/wod?day='+activeDay+'&practice=1'}>Build separately</a>
                {/if}
              </div>
            </div>
          {/if}
          <footer class="line apart">
            <div class="line addition">
              <select aria-label="Block type to add" bind:value={addRole}>
                {#each Object.entries(roles) as [key,label]}<option value={key}>{label}</option>{/each}
              </select>
              <button class="ghost" aria-label="Add block" aria-describedby={addition?'add-summary':undefined}
                disabled={busy || !addition} onclick={addBlock}>
                <i class="ri-add-line" aria-hidden="true"></i>Add block
                {#if addition && !('error' in addition)}
                  <span class={['estimate',{warn:addition.seconds>ctx.seconds || addition.issue}]}>
                    {addition.added<0?'−':'+'}{clock(Math.abs(addition.added))}
                  </span>
                {/if}
              </button>
            </div>
            <label class="line muted">Start on
              <select aria-label="Starting side for this WOD" value={sheet.firstSide} onchange={event => {
                const firstSide = event.currentTarget.value === 'left' ? 'left' : 'right'
                edit(s=>({...s,firstSide}))
              }}>
                <option value="right">Right</option>
                <option value="left">Left</option>
              </select>
            </label>
            <label class="line muted">Countdown (s)
              <input aria-label="Countdown in seconds" type="number" min="0" max="60" step="1" value={sheet.countdown}
                onchange={e => {const seconds = +e.currentTarget.value; edit(s => ({...s,countdown:seconds}))}} />
            </label>
          </footer>
          {#if addition}
            <p class="add-summary muted" id="add-summary" aria-live="polite">
              {#if 'error' in addition}
                {addition.error}
              {:else}
                {const item = $derived(addition.sheet.blocks[addition.index])}
                If added · {ctx.formats.get(item.format)?.name} · {clock(addition.seconds)} total
                {#if addRole!=='prep' && addition.warmup>0} · includes {clock(addition.warmup)} more warm-up{/if}
                {#if addition.seconds>ctx.seconds}<span class="warn"> · {clock(addition.seconds-ctx.seconds)} over time</span>{/if}
                {#if addition.issue}<span class="warn" title={addition.issue}> · exceeds the suggested dose</span>{/if}
              {/if}
            </p>
          {/if}
        {:else if view === 'Why this session'}
          <Reasoning {sheet} {ctx} onReview={area=>{checkArea=area;editing=true;window.scrollTo({top:0})}} onAdjust={async label=>{
            view='Session'
            await tick()
            const field = document.getElementById('load-'+label)
            field?.scrollIntoView({block:'center'})
            field?.focus({preventScroll:true})
          }}/>
        {:else}
          <div class="line apart">
            <label class="check"><input type="checkbox" bind:checked={strip} />Omit weights in export</label>
            <div class="line">
              <button class="ghost" disabled={busy} onclick={() => opening = true}>Open WOD</button>
              <button class="ghost" onclick={copyYaml} aria-label="Copy YAML">{confirmation === 'YAML copied.' ? 'Copied' : 'Copy YAML'}</button>
              <button class="ghost" onclick={() => download(yamlText, 'wod-' + activeDay + '.yaml')}>Download</button>
            </div>
          </div>
          <textarea aria-label="Workout YAML" class="code" readonly value={yamlText} spellcheck="false"></textarea>
          <p class="muted">This is the timer source. Edit the blocks here, or save to Planner for full YAML editing.</p>
        {/if}
      </div>
    </div>
    {#if matching}
      <MatchClock {ctx} {sheet} onClose={() => matching = false} onApply={applyMatch}/>
    {/if}
    {#if share && planned}
      <SharePlanModal open={share} plannedId={planned.id} title={sheet.title} defaultDate={activeDay}
        omitLoadsByDefault onClose={() => share = false} />
    {/if}
  {:else}
    <h1>WOD builder</h1>
    <p class="callout error" role="alert">{error || 'No session available.'}</p>
    <div class="line">
      {#if identity.userId}<button class="ghost" onclick={() => opening = true}>Open WOD</button>{/if}
      {#if identity.userId}<button class="ghost" onclick={() => {original = undefined; planned = undefined; editing = true}}>Review profile</button>{/if}
      {#if planned}<a class="action ghost" href={'/plan?day=' + day}>Edit in Planner</a>{/if}
      {#if original}
        <button class="ghost" onclick={() => {
          try {
            const query = planned ? 'planned=' + encodeURIComponent(planned.id) : 'wod=' + stageWorkout(writeDocument(original), undefined, identity.userId)
            window.location.href = '/timer?' + query
          } catch { error = 'Could not open this workout in Timer.' }
        }}>Open in Timer</button>
      {/if}
      <a class="action primary" data-sveltekit-reload href="/wod">Open fresh WOD</a>
    </div>
  {/if}
  {#if opening}
    <OpenWorkout {athlete} userId={identity.userId} day={activeDay} onClose={() => opening = false}/>
  {/if}
</div>

<style>
  h1 { font-size: clamp(1.75rem, 3vw, 2.45rem); letter-spacing: -.05em; }
  .announcement { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .done { color: var(--wod-good); }
  .callout { flex-wrap: wrap; }
  .callout > span { flex: 1 1 14rem; }
  .short { display: none; }
  .range-option { padding-block: .9rem; border-bottom: 1px solid var(--wod-line); font-size:.88rem; }
  .range-option,.range-option .line { flex-wrap:wrap; gap:.75rem; }
  .range-option p { margin:.2rem 0 0; }
  .top { gap: .85rem; }
  .top .actions :global(.action-menu:last-child > summary) {
    background: var(--color-accent); color: var(--color-on-accent); border-color: transparent; padding-inline: 1.1rem;
  }
  .workspace { display: grid; grid-template-columns: minmax(15rem, 18.5rem) minmax(0,1fr); gap: clamp(1rem, 2.8vw, 2.6rem); }
  .workspace > :global(aside) { padding: .6rem clamp(1rem,2.1vw,2rem) 1rem 0; border-right: 1px solid var(--wod-line); min-width: 0; }
  .training { min-width: 0; }
  .tabs { border-bottom: 1px solid var(--color-border-soft); margin-bottom: 1.15rem; }
  .views { gap: clamp(.85rem, 2vw, 2rem); }
  .views button {
    background: transparent; padding: 0; min-height: 2.7rem; border: 0; border-radius: 0;
    border-bottom: 2px solid transparent; color: var(--color-text-muted); margin-bottom: -1px;
  }
  .views [aria-pressed=true] { border-color: var(--accent-ink); color: var(--accent-ink); font-weight: 670; }
  .history { gap: .2rem; }
  .mobile { display: none; }
  .title-row { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: .8rem; align-items: start; margin: 0 0 1rem; }
  .title-row .title {
    display: grid; grid-template-columns: minmax(0,1fr); margin-bottom: .35rem;
    font: 680 clamp(1.45rem, 2.2vw, 2.15rem)/1.14 var(--font-display);
    letter-spacing: -.05em; color: var(--color-text-primary);
  }
  .title-row .title textarea, .title-row .title::after {
    grid-area: 1/1; font: inherit; letter-spacing: inherit; padding: 0; min-height: 0; resize: none; height: auto;
    border: 0; border-radius: 0; background: transparent; overflow: hidden; overflow-wrap: anywhere; white-space: pre-wrap;
  }
  .title::after { content: attr(data-title) " "; visibility: hidden; }
  .title-row .title:hover { box-shadow: 0 1px var(--color-border-hover); }
  .title-row p { max-width: 72ch; font-size: .865rem; }
  .total { display: grid; gap: .25rem; justify-items: end; font-size: .8rem; color: var(--wod-quiet); }
  .total strong { color: var(--color-text-primary); font: 660 clamp(1.7rem,2.5vw,2.45rem)/1.08 var(--font-display); letter-spacing: -.06em; }
  footer { border-top: 1px solid var(--wod-line); margin-top: .5rem; padding-top: 1.1rem; }
  footer select { width: auto; }
  footer input { width: 4.5rem; }
  .estimate { color:var(--wod-quiet); font-size:.8rem; }
  .warn { color:var(--wod-warn); }
  .add-summary { font-size:.8rem; margin:.45rem 0 0; line-height:1.55; }
  footer:not(:has(.addition:is(:hover,:focus-within))) + .add-summary { display:none; }
  .launch-note { padding: .5rem .75rem; white-space: normal; max-width: 22ch; }
  .callout button:last-child { margin-left: auto; }
  .training .code { margin-block: .85rem; }
  .alert-note { margin: 0 0 .75rem; }
  @media (max-width: 900px) {
    .workspace { grid-template-columns: minmax(0,1fr); gap: 0; }
    .workspace > :global(aside) { padding: 0 0 .6rem; border-right: 0; border-bottom: 1px solid var(--wod-line); }
    .mobile { display: inline-flex; }
  }
  @media (max-width: 650px) {
    .wod-page { gap: .65rem; }
    .wod-page .top { display: grid; grid-template-columns: minmax(0,1.3fr) repeat(2, minmax(0,1fr)); gap: .45rem; padding-bottom: .7rem; }
    h1 { grid-column: span 2; font-size: 1.65rem; }
    .top .actions { display: contents; }
    .top .actions > :first-child { border-color: transparent; background: transparent; justify-content: end; padding-right: .25rem; }
    .top .actions :is(button.ghost,a.action),
    .top .actions :global(.action-menu > summary) { padding-inline: .35rem; gap: .25rem; font-size: .82rem; }
    .top .actions :global(.action-menu > summary) { min-height: 44px; justify-content: center; }
    .top .actions :global(.action-menu:last-child > summary) { padding-inline: .25rem; }
    .long { display: none; }
    .short { display: inline; }
    .tabs { gap: .2rem; }
    .views { gap: .75rem; }
    .views button { font-size: .795rem; }
    .history button.icon { padding-inline: .2rem; min-width: 1.9rem; }
    .title-row { display: flex; flex-direction: column; gap: .6rem; }
    .title-row > div { width: 100%; }
    .title-row .title { font-size: clamp(1.2rem,5.2vw,1.65rem); }
    .total { display: flex; align-items: center; gap: .75rem; }
    .total strong { font-size: 1.38rem; }
    footer select { width: 9.5rem; }
  }
</style>
