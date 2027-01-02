<script lang="ts">
  import { competitionBell, bellMark } from '$lib/components/competitionBell'

  let { singles, pairs }: { singles: number[], pairs: number[] } = $props()
  const labels = $derived.by(() => {
    const all = [...new Set([...singles, ...pairs])].sort((a,b) => a - b)
    if (all.length <= 6) return all
    // Keep both ends of the rack and show matching pairs first. Use the
    // remaining slots to fill the widest gaps between displayed weights.
    const shown = new Set([0, all.length - 1])
    const paired = new Set(pairs)
    while (shown.size < 6) {
      let best = -1, widest = -1
      for (let i=1; i<all.length-1; i++) {
        if (shown.has(i)) continue
        const score = Math.min(...[...shown].map(index => Math.abs(index-i))) + (paired.has(all[i]) ? all.length : 0)
        if (score > widest) { best = i; widest = score }
      }
      shown.add(best)
    }
    return [...shown].sort((a,b) => a-b).map(i => all[i])
  })
  const slots = $derived(labels.length ? labels : [0,0,0,0,0,0])
</script>

<svg viewBox="0 0 640 133" fill="none" aria-hidden="true">
  <defs>
    <pattern id="rack-hatch" width="4" height="4" patternTransform="rotate(32)" patternUnits="userSpaceOnUse">
      <path d="M1 0v4" stroke="currentColor" stroke-width="1.3" />
    </pattern>
    <pattern id="rack-grid" width="16" height="16" patternUnits="userSpaceOnUse">
      <path d="M0 16V0h16" stroke="currentColor" stroke-width=".8" />
    </pattern>
  </defs>
  <rect x="0" y="0" width="640" height="133" fill="url(#rack-grid)" opacity=".085"/>
  <path d="M0 112.5h640" stroke="currentColor" opacity=".55"/>
  {#each Array(65) as _, i}
    <path d={'M' + (i*10) + ' 115v' + (i%10 === 0 ? 9 : 4)} stroke="currentColor" opacity=".6"/>
  {/each}
  {#each slots as kg, i}
    {const x = $derived(320 + (i - (slots.length - 1) / 2) * 99)}
    <g transform={'translate(' + (x-49) + ' 11) scale(2.57)'}>
      {#if kg && pairs.includes(kg)}
        <path transform="translate(5 -2)" d={competitionBell} fill="url(#rack-hatch)" fill-rule="evenodd" stroke="currentColor" stroke-width=".75" />
      {/if}
      <path d={competitionBell} fill={kg || i%3===2 ? 'currentColor':'var(--wod-paper)'} fill-rule="evenodd" stroke="currentColor" stroke-width=".7" />
      <path d="M7 17L6.2 26Q6 33 12 38H15Q10 32 11 25L12 17Z" fill={kg || i%3===2 ? 'var(--wod-paper)':'url(#rack-hatch)'} opacity=".34" />
      {#if kg}
        <text y="30" x="20" text-anchor="middle" fill="var(--wod-paper)" font-family="var(--font-display)"
          font-size={kg.toString().length > 2 ? 7 : 10} font-weight="700">{kg}</text>
      {:else}
        <path d={bellMark} fill={i%3===2?'var(--wod-paper)':'currentColor'}/>
      {/if}
    </g>
  {/each}
</svg>

<style>
  svg { width: 100%; display: block; color: var(--accent-ink); }
</style>
