<script lang="ts">
  import { modal } from '$lib/actions/modal'
  import { stageWorkout } from '$lib/timer/lib/sessionPlan'
  import { withoutLoads } from '$lib/timer/lib/workoutLoads'
  import { message } from '../client'
  import { clock, type Athlete } from '../model'
  import { previewImport, stageImport } from '../import'

  let { athlete, userId, day, onClose }: {
    athlete: Athlete, userId: string, day: string, onClose: () => void
  } = $props()
  let file: HTMLInputElement
  let review = $state.raw<ReturnType<typeof previewImport>>()
  let source = $state('')
  let omit = $state(false)
  let error = $state('')
  let reading = $state(false)

  function check(text: string) {
    review = undefined
    omit = false
    error = ''
    try { review = previewImport(text, athlete) }
    catch (e) { error = message(e) }
  }
  async function load(item?: File) {
    if (!item) return
    reading = true
    try {
      if (item.size > 1024000) throw new Error('Choose a smaller workout file.')
      source = await item.text()
      check(source)
    } catch (e) {
      review = undefined
      error = message(e)
    } finally {
      reading = false
      file.value = ''
    }
  }
  function open() {
    if (!review || reading) return
    try {
      if (review.reason) {
        const id = stageWorkout(omit ? withoutLoads(source).source : source,undefined,userId)
        window.location.assign('/timer?wod=' + encodeURIComponent(id))
      } else {
        const id = stageImport(source,userId,omit)
        window.location.assign('/wod?imported=' + encodeURIComponent(id) + '&day=' + encodeURIComponent(day))
      }
    } catch (e) { error = message(e) }
  }
</script>

<div class="shade"></div>
<div role="dialog" aria-modal="true" aria-labelledby="open-wod-title" {@attach modal(() => ({ onClose,initialFocus:'.pick' }))}>
  <header class="line apart">
    <h2 id="open-wod-title">Open WOD</h2>
    <button class="icon" aria-label="Close import" onclick={onClose}><i class="ri-close-line" aria-hidden="true"></i></button>
  </header>
  <div class="content">
    <div class="line">
      <input bind:this={file} type="file" aria-label="WOD file" accept=".yaml,.yml,.json,.txt" hidden onchange={e=>load(e.currentTarget.files?.[0])}/>
      <button class="ghost pick" disabled={reading} onclick={()=>file.click()}>
        <i class="ri-upload-2-line" aria-hidden="true"></i>{reading ? 'Reading…' : 'Choose file'}
      </button>
      <span class="muted">or paste workout YAML below</span>
    </div>
    <textarea aria-label="Paste workout YAML" class="code" bind:value={source} disabled={reading} spellcheck="false"
      oninput={()=>{ review = undefined; error = '' }} placeholder="title: …&#10;rounds: …"></textarea>
    {#if review}
      <div class="result" role="status">
        <strong>{review.title}</strong>
        <span>{clock(review.seconds)} · {review.blocks} {review.blocks === 1 ? 'block' : 'blocks'}</span>
      </div>
      {#if review.reason}<p class="alert-note">{review.reason}</p>{/if}
      {#if review.weighted}
        <label class="check"><input type="checkbox" bind:checked={omit}/>Remove weights from this copy</label>
      {/if}
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <p class="muted">Opens a separate copy in this tab. Save any edits you want to keep first. Your profile and saved plans stay unchanged.</p>
  </div>
  <footer class="line apart">
    <button class="ghost" onclick={onClose}>Cancel</button>
    {#if review}
      <button class="primary" disabled={reading} onclick={open}>{review.reason ? 'Open in Timer' : 'Open draft'}</button>
    {:else}
      <button class="primary" disabled={reading || !source.trim()} onclick={()=>check(source)}>Review YAML</button>
    {/if}
  </footer>
</div>

<style>
  .shade { position: fixed; inset: 0; z-index: 90; background: rgb(0 0 0 / 55%); }
  [role=dialog] {
    position: fixed; inset: 50% auto auto 50%; transform: translate(-50%, -50%); z-index: 91;
    width: min(38rem, calc(100vw - 1rem)); max-height: 92dvh; padding: clamp(.85rem,3vw,1.5rem);
    background: var(--wod-paper); border: 1px solid var(--wod-line); border-radius: var(--radius-card);
    display: grid; grid-template-rows: auto minmax(0,1fr) auto; gap: .85rem;
  }
  .content { overflow: auto; line-height: 1.45; display: flex; flex-direction: column; gap: .8rem; }
  .content > * { flex: 0 0 auto; }
  .content textarea.code { min-height: 7rem; height: min(29dvh,15rem); font-size: .85rem; }
  .result { display: flex; flex-wrap: wrap; gap: .4rem; justify-content: space-between; overflow-wrap: anywhere; }
  .result span { font-variant-numeric: tabular-nums; color: var(--accent-ink); }
  footer { padding-top: .75rem; border-top: 1px solid var(--wod-line); }
</style>
