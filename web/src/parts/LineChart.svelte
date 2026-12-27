<script lang="ts">
  import { CHART, type linePoints } from "../lib/charts"
  import { shortDate } from "../lib/dates"

  let { points, label }: { points: ReturnType<typeof linePoints>, label: string } = $props()

  const number = new Intl.NumberFormat("pt-BR")
</script>

<svg class="chart" viewBox="0 0 {CHART.width} {CHART.height}" role="img"
     aria-label="{label}: {points.map(({ date, value }) => `${number.format(value)} em ${shortDate(date)}`).join("; ")}">
  <polyline points={points.map(({ x, y }) => `${x},${y}`).join(" ")} />
  {#each points as { id, date, value, x, y, last, dated } (id)}
    <circle cx={x} cy={y} r="3.5" class={{ last }} />
    <text class="value" {x} y={y - 10}>{number.format(value)}</text>
    {#if dated}<text {x} y={CHART.height - 4}>{shortDate(date)}</text>{/if}
  {/each}
</svg>
