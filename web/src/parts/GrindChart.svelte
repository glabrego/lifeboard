<script lang="ts">
  import { CHART, type grindPoints } from "../lib/coffee"
  import { shortDate } from "../lib/dates"

  let { points }: { points: ReturnType<typeof grindPoints> } = $props()
</script>

<svg class="chart" viewBox="0 0 {CHART.width} {CHART.height}" role="img"
     aria-label="Cliques por extração: {points.map((point) => point.clicks).join(", ")}">
  <polyline points={points.map(({ x, y }) => `${x},${y}`).join(" ")} />
  {#each points as { brew, clicks, x, y, last, dated } (brew.id)}
    <circle cx={x} cy={y} r="3.5" class={{ last }} />
    <text class="value" {x} y={y - 10}>{clicks}</text>
    {#if dated}<text {x} y={CHART.height - 4}>{shortDate(brew.date)}</text>{/if}
  {/each}
</svg>
