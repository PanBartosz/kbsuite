<script lang="ts">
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
    {const scale = $derived(kg ? .58 + .55 * kg / slots[slots.length - 1] : .56 + i * .12)}
    {const x = $derived(320 + (i - (slots.length - 1) / 2) * 99)}
    <g transform={'translate(' + x + ' 112) scale(' + scale + ')'}>
      <path d="M-39 0h82l6 5h-77Z" fill="url(#rack-hatch)" opacity=".7"/>
      <g opacity={kg ? 1 : .87}>
        {#if kg && pairs.includes(kg)}
          <path d="M16-80Q49-91 35-49Q64-34 40-3H20" fill="url(#rack-hatch)" stroke="currentColor" stroke-width="2"/>
        {/if}
        <path d="M-20-45Q-39-85 0-84T20-45" stroke="currentColor" stroke-width="9"/>
        <path d="M-26-1C-55-39-28-63 0-63S55-39 26-1Z" fill={kg || i%3===2 ? 'currentColor':'var(--wod-paper)'} stroke="currentColor" stroke-width="2"/>
        <path d="M-25-3C-53-37-22-65 9-60Q-23-50-12-3Z" fill={kg || i%3===2 ? 'var(--wod-paper)':'url(#rack-hatch)'} opacity=".55"/>
        {#if kg}
          <text y="-21" x="1" text-anchor="middle" fill="var(--wod-paper)" font-family="var(--font-display)"
            font-size={kg.toString().length > 2 ? 17 : 24} font-weight="700">{kg}</text>
        {:else}
          <path d="M0-44L-15-19H-7L8-44H0ZM14-44L-1-19H7L22-44Z" fill={i%3===2?'var(--wod-paper)':'currentColor'}/>
        {/if}
      </g>
    </g>
  {/each}
</svg>

<style>
  svg { width: 100%; display: block; color: var(--accent-ink); }
</style>
