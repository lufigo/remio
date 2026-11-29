<script lang="ts">
  import { loadTabler, tabler } from "../lib/tabler.svelte";
  import Icon from "./Icon.svelte";
  let { name, size = 14 }: { name: string | null; size?: number } = $props();
  $effect(() => { if (name) void loadTabler(); });
  const svg = $derived(name ? tabler.all?.get(name)?.svg : undefined);
</script>

{#if svg}<svg class="i" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">{@html svg}</svg>{:else}<Icon name="list" {size} />{/if}

<style>
  .i{stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
</style>
