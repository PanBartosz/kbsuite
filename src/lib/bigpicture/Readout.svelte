<script lang="ts">
  import { competitionBell } from '$lib/components/competitionBell'
  import { loadLabel } from '$lib/timer/lib/workoutLoads'
  import { handGuide, type WorkInfo } from '$lib/timer/lib/workoutTargets'
  import { clock } from '$lib/wod/model'
  import type { BoardLayout } from './preferences'
  import './readout.css'

  type Work = WorkInfo & {
    setLabel: string
    cycle?: number
    cycles?: number
    setNumber?: number
    setCount?: number
    step?: number
    steps?: number
    firstSide?: string
    repCounterEnabled?: boolean
    drills?: unknown[]
  }
  type Phase = { type: string, durationSeconds: number, metadata: Work }
  let { layout, phase, seconds, mode, count, intervalLabel = '', previewSet = null, paused = false, onToggle }: {
    layout: BoardLayout
    phase: Phase
    intervalLabel?: string
    previewSet?: Phase | null
    seconds: number
    mode: string
    count: number
    paused?: boolean
    onToggle?: () => void
  } = $props()
  const work = $derived(phase.metadata)
  const nextTarget = $derived(previewSet?.metadata)
  const target = $derived(nextTarget ?? work)
  const fraction = $derived(phase.durationSeconds > 0 ? Math.max(0, Math.min(1, 1 - seconds / phase.durationSeconds)) : 0)
  const guide = $derived(handGuide(phase, seconds))
  const switchIn = $derived(guide?.switchIn ?? 0)
  const side = $derived(guide?.side ?? (work.side === 'right' ? 'Right' : work.side === 'left' ? 'Left' : ''))
  const hand = $derived(side && side + (work.style === 'pace' ? ' hand' : ' side'))
  const name = $derived(intervalLabel || (side && work.setLabel.endsWith(' · ' + side)
    ? work.setLabel.slice(0,-side.length-3) : work.setLabel))
  // Only preview a side if this set has an explicit side or a timed hand change.
  const startSide = $derived(previewSet && nextTarget?.side === 'switch'
    ? handGuide(previewSet,previewSet.durationSeconds)?.side
    : nextTarget?.side === 'left' ? 'Left' : nextTarget?.side === 'right' ? 'Right' : '')
  const cue = $derived(startSide ? 'Next · ' + startSide
    : hand || (work.drills ? 'At your pace' : work.bells === 2 ? 'Double' : ''))
  const isRest = $derived(phase.type === 'rest' || phase.type === 'roundRest')
  const time = $derived(clock(Math.max(0, Math.ceil(seconds))))
  const goal = $derived(target.tasks?.length ? 0 : target.plannedReps || 0)
  const perSide = $derived(target.side === 'switch' && goal % 2 === 0 ? goal/2 : 0)
  const counting = $derived(work.repCounterEnabled && mode !== 'disabled')
  const value = $derived(counting ? count : goal || null)
  const counterLabel = $derived(counting ? 'Reps' : goal ? (nextTarget ? 'Next target' : 'Target reps') : 'Elapsed')
  const load = $derived(target.weight ? loadLabel(target.weight, target.bells) : '')
  const info = $derived([
    (work.cycles ?? 0) > 1 && 'Round ' + work.cycle + ' of ' + work.cycles,
    work.step && work.steps && 'Step ' + work.step + ' of ' + work.steps,
    (work.setCount ?? 0) > 1 && 'Set ' + work.setNumber + ' of ' + work.setCount
  ].filter(Boolean).join(' · '))
  const params = $derived.by(() => {
    const rows = []
    if (load) rows.push({ key:'Weight', value:load, unit:'kg' })
    if (target.targetRpm) rows.push({ key:'Target pace', value:target.targetRpm, unit:'rpm' })
    if (perSide && layout !== 'score') rows.push({ key:'Per side', value:perSide, unit:layout === 'dial' ? 'reps' : 'per side' })
    return rows
  })
  const modeName = $derived(mode === 'lockout' ? 'Lockout mode' : 'Swing mode')
  const short = $derived(layout === 'split' || layout === 'band' || layout === 'dial')
</script>

{#snippet timer()}
  <span class={['bp-digits', {extra:time.length > 5}]}>{time}</span>
{/snippet}
{#snippet change()}
  {#if switchIn}
    <span class="bp-switch">
      {#if layout !== 'split'}<i class="ri-arrow-left-right-line" aria-hidden="true"></i>{/if}
      Switch in
      <strong>{#if layout === 'split' || switchIn >= 60}{clock(switchIn)}{:else}{switchIn}<small>s</small>{/if}</strong>
    </span>
  {/if}
{/snippet}
{#snippet indicator()}
  {#if counting}<span class="bp-mode">{modeName}</span>{/if}
{/snippet}
{#snippet counter()}
  <span class={['bp-count', {many:(value ?? 0) >= 100, double:(value ?? 0) >= 10}]}>
    {#if value != null}
      <b>{value}</b>
      {#if counting && goal}<span>of {goal}</span>{/if}
      {#if short}<small>{counting ? 'reps' : nextTarget ? 'reps next' : 'target reps'}</small>
      {:else if nextTarget}<small>reps</small>{/if}
    {:else}
      <b class="bp-elapsed">{clock(Math.max(0, Math.floor(phase.durationSeconds - seconds)))}</b>
      {#if short}<small>elapsed</small>{/if}
    {/if}
  </span>
{/snippet}
{#snippet numbers()}
  {#each params as item}
    <span class="bp-stat" aria-label={item.key + ' ' + item.value + ' ' + item.unit}>
      {#if layout === 'dial'}<span>{item.key}</span>
      {:else if layout !== 'band' && layout !== 'halves'}
        {#if item.key === 'Weight'}
          <svg viewBox="0 0 40 40" aria-hidden="true"><path d={competitionBell} fill="none" stroke="currentColor" stroke-width="2.1" /></svg>
        {:else}
          <i class={item.key === 'Target pace' ? 'ri-speed-up-line' : 'ri-arrow-left-right-line'} aria-hidden="true"></i>
        {/if}
      {/if}
      <b>{item.value} <small>{item.unit}</small></b>
    </span>
  {/each}
{/snippet}

<div class="bp-head">
  <strong class={{long:name.length > 29, 'timer-display__phase-type':!!intervalLabel}} title={name}>{name}</strong>
  {#if info}<span class="bp-sequence">{info}</span>{/if}
  {#if layout === 'score'}{@render indicator()}{/if}
</div>

{#if short}
  <div class="bp-gauge">
    {@render counter()}
    <div>
      {#if counting && goal > 0 && goal <= 18 && Number.isInteger(goal)}
        <span class="bp-pips" aria-hidden="true">
          {#each Array(goal) as _, i}<i class={{hit:i < count}}></i>{/each}
        </span>
      {/if}
      {@render indicator()}
    </div>
  </div>
{:else if layout !== 'score' && counting}
  <div class="bp-camera-mode">{@render indicator()}</div>
{/if}

{#if layout !== 'dial' && params.length}
  <div class={['bp-params', {wide:load.length > 4}]}>{@render numbers()}</div>
{/if}

<div class={['bp-action', {paused}]}>
  {#if layout === 'split'}
    <div class="bp-red">
      {@render timer()}
      <div class="bp-side"><b>{cue || 'Time left'}</b>{@render change()}</div>
      <div class="bp-track"><i style:width={fraction*100+'%'}></i></div>
    </div>
  {:else if layout === 'band'}
    {@render timer()}
    {#if cue}<div class="bp-band"><b>{cue}</b>{@render change()}</div>
    {:else}<div class="bp-track"><i style:width={fraction*100+'%'}></i></div>{/if}
  {:else if layout === 'dial'}
    <div class="bp-dial">
      <svg viewBox="0 0 200 200" fill="none" aria-hidden="true">
        <circle cx="100" cy="100" r="92" stroke="var(--bp-line)" stroke-width="7"/>
        <circle cx="100" cy="100" r="92" stroke="var(--color-accent)" stroke-width="7" stroke-linecap="round"
          pathLength="100" stroke-dasharray={fraction*100+' 100'} transform="rotate(-90 100 100)" />
        {#each Array(60) as _, i}
          <path d={i%5 ? 'M100 16v3' : 'M100 16v7'} stroke="var(--color-text-muted)" opacity={i%5 ? .47 : .95} transform={'rotate('+i*6+' 100 100)'}/>
        {/each}
        {#if guide}<path d="M100 185v12" stroke="currentColor" stroke-width="2" />{/if}
      </svg>
      {@render timer()}<b>{cue}</b>
    </div>
    <div class="bp-values">{@render change()}{@render numbers()}</div>
  {:else if layout === 'focus'}
    <div class="bp-priority">
      {#if switchIn}
        <b>{hand}</b><span><i class="ri-arrow-left-right-line" aria-hidden="true"></i> Switch in</span>
        <strong class={{wide:switchIn >= 60}}>{#if switchIn >= 60}{clock(switchIn)}{:else}{switchIn}<small>s</small>{/if}</strong>
      {:else if hand}
        <strong>{side}</strong><span>{work.style === 'pace' ? 'Hand' : 'Side'}</span>
      {:else}
        <strong class="phase">{cue || (isRest ? 'Rest' : intervalLabel ? 'Get ready' : 'Work')}</strong>
      {/if}
    </div>
    <div class="bp-stack">
      <div><div class="bp-key">Time left</div>{@render timer()}</div>
      <div class="bp-track"><i style:width={fraction*100+'%'}></i></div>
      <div><div class="bp-key">{counterLabel}</div>{@render counter()}</div>
    </div>
  {:else if layout === 'halves'}
    <div class="bp-twins">
      <div><div class="bp-key">Time left</div>{@render timer()}</div>
      <div><div class="bp-key">{counterLabel}</div>{@render counter()}</div>
    </div>
    <div class="bp-lanes">
      {#if guide}
        {#each (work.firstSide === 'left' ? ['Left','Right'] : ['Right','Left']) as arm, i}
          <div class={{active:arm === side}}>
            <strong>{arm} {work.style === 'pace' ? 'hand' : 'side'}</strong>
            <div class="bp-track"><i style:width={Math.max(0,Math.min(1,fraction*2-i))*100+'%'}></i></div>
          </div>
        {/each}
      {:else}
        <div class="active">
          <strong class="bp-single">{cue}</strong>
          <div class="bp-track"><i style:width={fraction*100+'%'}></i></div>
        </div>
      {/if}
    </div>
    {@render change()}
  {:else}
    <div class="bp-key">Time left</div>
    {@render timer()}
    <b>{cue}</b>{@render change()}
  {/if}
  {#if onToggle}
    <button class="bp-tap" type="button" aria-pressed={paused} aria-label={paused ? 'Timer paused. Tap to resume.' : 'Timer running. Tap to pause.'} onclick={onToggle}></button>
  {/if}
</div>

{#if layout === 'score'}
  <div class="bp-score">
    <div class="bp-key">{counterLabel}</div>
    {@render counter()}
    {#if perSide}<span>{perSide} per side</span>{/if}
  </div>
{/if}
