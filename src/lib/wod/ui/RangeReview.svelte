<script lang="ts">
  import { untrack } from 'svelte'
  import { clock, localDate, type RangeCheck, type Rules } from '../model'
  import type { Analysis } from '../history'
  import { emphasisNames, observation, rangeStatus } from '../mobility'
  import WeeklyTime from './WeeklyTime.svelte'

  let { checks=$bindable(), guide, review, initial }: {
    checks?:RangeCheck[], guide:NonNullable<Rules['coaching']>, review:Analysis, initial?:string
  } = $props()
  const today = localDate()
  let selected = $state(untrack(()=>initial ?? guide.areas[0].id))
  const area = $derived(guide.areas.find(a=>a.id===selected) ?? guide.areas[0])
  const status = $derived(rangeStatus(review,area.id,guide.focusDays))
  const records = $derived((checks ?? []).filter(e=>e.area===area.id).sort((a,b)=>b.day.localeCompare(a.day)))
  let when = $state(today)
  const entry = $derived(records.find(e=>e.day===when))

  function add() {
    if (!when || when>today || entry) return
    checks = [{ day:when, area:area.id, emphasis:'auto' },...checks ?? []]
  }
</script>

<div class="review">
  <header>
    <h2>Mobility checks</h2>
    <p>Compare the same position before training under similar conditions. Use a comfortable range. Record how it felt or add a distance when the check uses one.</p>
  </header>
  <div class="fields">
    <label class="field">Area to check
      <select aria-label="Area to check" value={area.id} onchange={e=>{selected=e.currentTarget.value;when=today}}>
        {#each guide.areas as a}<option value={a.id}>{a.name}</option>{/each}
      </select>
    </label>
    <label class="field">Check date
      <input type="date" aria-label="Check date" max={today} bind:value={when} />
    </label>
  </div>
  <div>
    <h3>{area.aim}</h3>
    <p>{area.check}</p>
  </div>
  {#if entry}
    <div class="record">
      {#if area.measurement}
        <h3>{area.measurement}</h3>
        <div class="fields">
          <label class="field">Left
            <input aria-label="Left distance in cm" type="number" min="0" max="500" step="any" bind:value={entry.left} />
          </label>
          <label class="field">Right
            <input aria-label="Right distance in cm" type="number" min="0" max="500" step="any" bind:value={entry.right} />
          </label>
        </div>
      {/if}
      <label class="field">Observation
        <input aria-label="Range observation" value={entry.note??''} maxlength="240" required={!area.measurement}
          placeholder="Position, limits or a change since the last check" oninput={e=>entry.note=e.currentTarget.value||undefined}/>
      </label>
      <div class="line apart">
        <label class="field">For the next {guide.focusDays} days
          <select aria-label="Mobility priority after check" bind:value={entry.emphasis}>
            {#each Object.entries(emphasisNames) as [key,label]}<option value={key}>{label}</option>{/each}
          </select>
        </label>
        <button type="button" class="link" onclick={()=>checks=checks?.filter(e=>e!==entry)}>Remove check</button>
      </div>
      <p class="muted">Priority affects automatic suggestions. Choosing a specific area for a WOD takes precedence. Save your profile to keep this check.</p>
    </div>
  {:else}
    <div class="line">
      <button type="button" class="ghost" disabled={!when||when>today||(checks?.length??0)>=500} onclick={add}>
        <i class="ri-add-line" aria-hidden="true"></i> Add check
      </button>
      {#if status.due}<b>Time for a new check</b>
      {:else if status.log || status.check}<span>Review in {status.remaining} {status.remaining===1?'day':'days'}</span>{/if}
    </div>
  {/if}
  {#if records.length}
    <div class="list">
      <h3>Recorded checks</h3>
      {#each records as item}
        <button type="button" class="history" aria-label={'Review check from '+item.day} aria-pressed={entry===item} onclick={()=>when=item.day}>
          <span>{item.day}</span>
          <div>{observation(item) || 'Add an observation'}<small>{emphasisNames[item.emphasis]}</small></div>
          <i class="ri-pencil-line" aria-hidden="true"></i>
        </button>
      {/each}
    </div>
  {/if}
  {#if status.log}
    <div>
      <h3>Confirmed holds per side</h3>
      <WeeklyTime log={status.log} target={guide.weeklyHoldSeconds}/>
      <p>Bars compare the shorter side with the {clock(guide.weeklyHoldSeconds)} weekly practice target. Time alone cannot establish a change in range of motion.</p>
    </div>
  {/if}
  <p class="muted">Checks are part of your private profile and its export. Shared workout YAML contains only the exercises and prescriptions.</p>
</div>

<style>
  .review,.record { display:grid; gap:1.15rem; min-width:0; }
  .record { padding:1rem 0; gap:.9rem; border-block:1px solid var(--wod-line); }
  .fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:.85rem; }
  .field { min-width:0; }
  .review p,.review span { font-size:.86rem; line-height:1.55; }
  h3 { font-size:1rem; font-weight:650; }
  h2+p,h3+p,h3+button { margin-top:.4rem; }
  .list { max-height:18rem; overflow-y:auto; }
  .history { display:grid; width:100%; grid-template-columns:auto minmax(0,1fr) auto; align-items:start;
    gap:1rem; padding:.7rem 0; border-top:1px solid var(--wod-line); text-align:left; font-size:.86rem;
    font-weight:500; border-radius:0; overflow-wrap:anywhere; }
  .history span { font-variant-numeric:tabular-nums; }
  .history small { display:block; color:var(--color-text-secondary); font-size:.8rem; margin-top:.2rem; }
  .history[aria-pressed=true] span { color:var(--accent-ink); font-weight:650; }
  @media(max-width:500px) { .fields { grid-template-columns:minmax(0,1fr); } .history { gap:.6rem; } }
</style>
