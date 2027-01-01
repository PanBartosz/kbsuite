<script lang="ts">
  import { page } from '$app/state'
  import Builder from '$lib/wod/ui/Builder.svelte'
</script>

{#key page.url.search}
  <Builder search={page.url.search}/>
{/key}
