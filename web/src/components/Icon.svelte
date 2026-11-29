<script lang="ts">
  // Tabler icons (outline), see ../lib/ui-icons.json and the tabler plugin in vite.config.ts
  import ui from "virtual:tabler-ui";
  import type names from "../lib/ui-icons.json";
  let { name, size = 20 }: { name: keyof typeof names; size?: number } = $props();
</script>

<svg class="i" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">{@html ui[name]}</svg>

<style>
  .i{stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
</style>
