<script lang="ts">
  import Readout from './Readout.svelte'
  import { layouts, pictureLayout, pictureProgress, type PicturePreferences } from './preferences'

  let { preferences, onChange, theme }: {
    preferences: PicturePreferences
    onChange: (patch: PicturePreferences) => void
    theme: string
  } = $props()
  const layout = $derived(pictureLayout(preferences))
  const progress = $derived(pictureProgress(preferences))
  const options = [
    { id: 'time', name: 'Time', hint: 'Work, rest and transitions are drawn to scale.' },
    { id: 'sets', name: 'Sets', hint: 'Short sets get more space. R and L show the working side.' },
    { id: 'simple', name: 'Simple', hint: 'Two bars show progress through the current interval and the workout.' }
  ] as const
  // Static sample for the thumbnails only. Never starts the clock or counter.
  const sample = {
    type:'work', durationSeconds:60,
    metadata:{ setLabel:'One-arm long cycle', style:'pace', side:'switch', firstSide:'right', cycle:1, cycles:3,
      weight:20, plannedReps:6, targetRpm:6, repCounterEnabled:true }
  } as const
</script>

<div class="selector theme-sample" data-theme={theme}>
  <div class="row">
    <h3>Big Picture</h3>
    <button class="classic" type="button" aria-pressed={layout === 'classic'} onclick={() => onChange({bigPictureLayout:'classic'})}>Classic</button>
  </div>
  <div class="previews" role="group" aria-label="Big Picture layouts">
    {#each layouts as option, i}
      <button type="button" aria-pressed={layout === option.id} onclick={() => onChange({bigPictureLayout:option.id})}>
        <div class="bp-screen" aria-hidden="true" inert>
          <div class="bp-grid" data-layout={option.id}>
            <Readout layout={option.id} phase={sample} seconds={39} count={2} mode="lockout" />
            <div class="thumb-camera"><i class="ri-camera-line"></i></div>
          </div>
        </div>
        <span><b>0{i+1}</b> {option.name}</span>
      </button>
    {/each}
  </div>
  <p>Layouts apply to work intervals on wide screens. Phones, drills and the fullscreen camera overlay keep their own controls.</p>
  <div class="row">
    <h4>Workout progress</h4>
    <div role="group" aria-label="Workout progress">
      {#each options as option}
        <button type="button" aria-pressed={progress === option.id} onclick={() => onChange({bigPictureProgress:option.id})}>{option.name}</button>
      {/each}
    </div>
  </div>
  <p>{options.find(item => item.id === progress)?.hint}</p>
</div>

<style>
  .selector {display:grid;gap:.68rem;container-type:inline-size;color:var(--color-text-primary);background:transparent}
  .row {display:flex;flex-wrap:wrap;gap:.45rem;align-items:center;justify-content:space-between}
  h3,h4,p {margin:0}
  h3 {font-size:1.15rem}
  h4 {font-size:1rem}
  p {color:var(--color-text-secondary);font-size:.875rem;line-height:1.38}
  button {min-width:0;border:1px solid var(--color-border);border-radius:var(--radius-control);cursor:pointer;background:var(--color-surface-1);color:var(--color-text-primary);font-weight:550;font-size:.88rem}
  button:hover,button:focus-visible {border-color:var(--accent-ink)}
  button[aria-pressed=true] {border-color:var(--accent-ink);color:var(--accent-ink);box-shadow:0 0 0 1px var(--accent-ink)}
  .row div {display:flex;gap:.35rem}
  .row button {padding:.37rem .77rem}
  .previews {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.6rem}
  .previews button {padding:0;display:block;overflow:hidden;text-align:left}
  .bp-screen {background:var(--color-bg);aspect-ratio:2.38;padding:4%;pointer-events:none}
  .thumb-camera {grid-area:cam;background:var(--color-surface-3);display:grid;place-items:center;color:var(--color-text-muted);font-size:5cqw}
  .previews button>span {display:block;padding:.36rem .45rem;font-size:.84rem;white-space:nowrap;letter-spacing:-.02em}
  b {font-weight:600;margin-right:.25rem;color:var(--accent-ink)}
  @container(max-width:495px) { .previews {grid-template-columns:repeat(2,minmax(0,1fr))} }
  @container(max-width:278px) { .previews {grid-template-columns:1fr} }
</style>
