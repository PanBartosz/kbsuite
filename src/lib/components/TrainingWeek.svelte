<script lang="ts">
  import { onMount } from 'svelte'

  type Entry = { id: string, title: string, planned_for: number }
  type Log = { at: number, title: string, seconds: number, plan?: string | null }
  let { planned, sessions, keyFor }: {
    planned: Entry[], sessions: Log[], keyFor: (ts: number) => string
  } = $props()

  let now = $state(0)
  let offset = $state(0)
  const today = $derived(keyFor(now))
  const week = $derived.by(() => {
    const monday = new Date(now)
    monday.setHours(12,0,0,0)
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) + offset * 7)
    return Array.from({length:7}, (_,i) => {
      const date = new Date(monday)
      date.setDate(monday.getDate() + i)
      const key = keyFor(date.getTime())
      const done = sessions.filter(entry => keyFor(entry.at) === key)
      const upcoming = planned.filter(entry => keyFor(entry.planned_for) === key && !done.some(s => s.plan === entry.id))
      const names = [...done,...upcoming].map(entry => entry.title).filter(Boolean)
      const minutes = Math.round(done.reduce((sum,entry) => sum + entry.seconds,0)/60)
      const detail = [
        done.length && (minutes ? minutes + ' min' : done.length + ' done'),
        upcoming.length && upcoming.length + ' planned'
      ].filter(Boolean).join(' · ')
      const label = date.toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})
      return { key, date, detail, planned:upcoming.length, done:done.length, label, names }
    })
  })
  const monthDay = (date: Date) => date.toLocaleDateString(undefined,{month:'short',day:'numeric'})
  const total = $derived(week.reduce((sum,d) => sum + d.done,0))
  const upcoming = $derived(week.reduce((sum,d) => sum + d.planned,0))

  onMount(() => {
    now = Date.now()
    const checkDate = () => {
      if (keyFor(now) !== keyFor(Date.now())) now = Date.now()
    }
    window.addEventListener('focus', checkDate)
    return () => window.removeEventListener('focus', checkDate)
  })
</script>

<nav class="week" aria-label="Training week">
  {#if now}
    <div class="bar">
      <div class="week-switch">
        <button aria-label="Previous week" onclick={() => offset--}><i class="ri-arrow-left-s-line" aria-hidden="true"></i></button>
        <button class="focus" aria-label="Go to current week" title="Go to current week" onclick={() => offset=0}>
          {monthDay(week[0].date)} – {monthDay(week[6].date)}
        </button>
        <button aria-label="Next week" onclick={() => offset++}><i class="ri-arrow-right-s-line" aria-hidden="true"></i></button>
      </div>
      <span class="counts" aria-live="polite">
        <i class="ri-check-line" aria-hidden="true"></i>{total} done
        <i class="ri-calendar-event-line" aria-hidden="true"></i>{upcoming} planned
      </span>
      <a class="planner" href={'/plan?day=' + (offset ? week[0].key : today)}>Planner <i class="ri-arrow-right-up-line" aria-hidden="true"></i></a>
    </div>
    <div class="days">
      {#each week as day}
        {const title = $derived([day.label,day.detail,...day.names].filter(Boolean).join(' · '))}
        <a class={['day',{active:day.key===today, trained:day.done, scheduled:day.planned}]}
          aria-label={title} aria-current={day.key === today ? 'date' : undefined}
          href={'/plan?day=' + day.key} {title}>
          <div class="date">
            <time datetime={day.key}>
              <span>{day.date.toLocaleDateString(undefined,{weekday:'short'})}</span>
              <strong>{day.date.getDate()}</strong>
            </time>
            {#if day.done}<i class="ri-check-line" aria-hidden="true"></i>{/if}
            {#if day.planned}<i class="ri-calendar-event-line" aria-hidden="true"></i>{/if}
          </div>
          <span class="name">
            {#if day.names.length}{day.names[0]}{:else if day.detail}{day.detail}{:else}<span class="free">—</span>{/if}
          </span>
          {#if day.names.length > 1}<small>+{day.names.length-1}</small>{/if}
        </a>
      {/each}
    </div>
  {/if}
</nav>

<style>
  .week { min-height: 7.25rem; min-width: 0; font-variant-numeric: tabular-nums; }
  .bar, .week-switch, .counts, .planner, .date, time { display: flex; align-items: center; }
  .bar { gap: 1.15rem; margin-bottom: .48rem; font-size: .82rem; }
  .week-switch { margin-left: -.5rem; }
  button { background: transparent; padding: 0 .45rem; color: var(--color-text-secondary); border: none; min-height: 1.94rem; }
  button i { font-size: 1.1rem; }
  button.focus { font-size: .88rem; font-weight: 640; color: var(--color-text-primary); }
  button:hover { background: var(--color-surface-3); color: var(--accent-ink); }
  .counts { color: var(--color-text-muted); gap: .35rem; }
  .counts i, .date i { font-size: 1.05rem; color: var(--accent-ink); }
  .counts i + i { margin-left: .5rem; }
  .counts i:first-child, .day .ri-check-line { color: var(--success-ink, var(--accent-ink)); }
  .planner { gap: .32rem; margin-left: auto; font-weight: 570; color: var(--accent-ink); }
  .days { display: grid; grid-template-columns: repeat(7,minmax(0,1fr)); border-block: 1px solid var(--color-border); }
  .day { min-width: 0; position: relative; padding: .6rem .9rem .65rem; color: var(--color-text-primary); }
  .day + .day { border-left: 1px solid var(--color-border); }
  .day:hover { background: var(--tint); }
  .day.active { box-shadow: inset 0 3px var(--color-accent); background: color-mix(in srgb,var(--color-accent) 7%,transparent); }
  .date { gap: .2rem; }
  time { gap: .5rem; margin-right: auto; align-items: baseline; }
  time span { font-size: .78rem; font-weight: 520; color: var(--color-text-muted); }
  time strong { font: 660 1.28rem/1.16 var(--font-display); letter-spacing: -.035em; }
  .active time strong, .active time span { color: var(--accent-ink); }
  .name { font-size: .78rem; line-height: 1.4; display: block; margin-top: .33rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .free { color: var(--color-text-muted); }
  .name:has(+ small) { padding-right: 1.5rem; }
  small { position: absolute; right: .75rem; bottom: .7rem; font-size: .7rem; color: var(--accent-ink); }
  @media (max-width: 920px) {
    .day { padding-inline: .5rem; }
    time { gap: .3rem; }
  }
  @media (max-width: 700px) {
    .week { min-height: 6rem; }
    .bar { font-size: .775rem; gap: .5rem; margin-bottom: .2rem; }
    .counts, .day .name, .day small, .date i { display: none; }
    button.focus { font-size: .805rem; }
    .day { padding: .48rem .08rem .7rem; }
    time { flex-direction: column; align-items: center; width: 100%; gap: .07rem; }
    time span { font-size: .69rem; }
    time strong { font-size: 1.1rem; }
    .day.trained::after, .day.scheduled::before {
      content: ''; width: .3rem; height: .3rem; border-radius: 50%; color: var(--accent-ink);
      position: absolute; bottom: .27rem; left: 50%; transform: translateX(-50%);
    }
    .day.trained::after { background: currentColor; }
    .day.scheduled::before { border: 1px solid; }
    .trained.scheduled::before { margin-left: .27rem; }
    .trained.scheduled::after { margin-left: -.27rem; }
  }
</style>
