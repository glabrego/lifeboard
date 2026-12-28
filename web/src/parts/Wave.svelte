<script lang="ts">
  // One bar for each level, from 0 to 1. How many fit depends on the place, so it asks
  // for them. With "heard", the beginning is in another color, up to --part.
  let { bars, heard = false }: { bars: (most: number) => number[], heard?: boolean } = $props()

  // In px. Whole ones, so the bars are sharp.
  const BAR = 3
  const STEP = 6
  const HEIGHT = 28

  let width = $state(0)
  const levels = $derived(bars(Math.floor((width + STEP - BAR) / STEP)))
  // The round ends make a dot of silence.
  const path = $derived(levels.map((level, i) => {
    const half = Math.max(level * (HEIGHT - BAR) / 2, 0.01)
    return `M${i * STEP + BAR / 2} ${HEIGHT / 2 - half}v${half * 2}`
  }).join(""))
</script>

{#snippet drawn(name: string)}<svg class={name} width={levels.length * STEP - STEP + BAR} height={HEIGHT} aria-hidden="true"><path d={path} /></svg>{/snippet}

<div class="wave" bind:clientWidth={width}>
  {#if levels.length}{@render drawn("rest")}{#if heard}{@render drawn("heard")}{/if}{/if}
</div>
