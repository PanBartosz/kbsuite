<script lang="ts">
  import { qualityLabels, liftReviews, type LiftEntry, type LiftQuality } from './liftFeedback'

  let { entries, disabled = false, onChange }: {
    entries: LiftEntry[]
    disabled?: boolean
    onChange: (id:string, quality:LiftQuality)=>void
  } = $props()
  const reviews = $derived(liftReviews(entries))
</script>

{#if reviews.size}
  <section class="lifts" aria-label="Technique and rest">
    <strong>Technique & rest</strong>
    <div class="fields">
      {#each [...reviews] as [id,review] (id)}
        <label>
          <span>{review.name}</span>
          <select {disabled} value={review.quality??''} aria-label={'Technique and rest for '+review.name}
            onchange={e=>onChange(id,(e.currentTarget.value||undefined) as LiftQuality)}>
            <option value="">Not rated</option>
            {#each Object.entries(qualityLabels) as [value,name]}
              <option {value}>{name}</option>
            {/each}
          </select>
        </label>
      {/each}
    </div>
    <small>Optional. Extra rest or loss of control holds back this lift, even if you reached every rep target.</small>
  </section>
{/if}

<style>
  .lifts { padding:.65rem; display:grid; gap:.35rem; min-width:0; border-bottom:1px solid var(--color-border); }
  strong { font-size:.9rem; }
  small { font-size:.81rem; color:var(--color-text-secondary); }
  .fields { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr)); gap:.45rem 1rem; }
  label { display:grid; min-width:0; gap:.18rem; font-size:.87rem; }
  span { font-weight:550; overflow-wrap:anywhere; }
  select { min-width:0; width:100%; padding:.4rem; border:1px solid var(--color-border); background:var(--color-surface-1); color:var(--color-text-primary); border-radius:var(--radius-control); font:inherit; }
</style>
