<script lang="ts">
  import { bars, BARS } from "../lib/charts"
  import { count } from "../lib/coffee"
  import { shortDate } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { measured, weeks } from "../lib/measures"

  const WEEKS = 13
  const shown = $derived(weeks(measured(lifeboard.days, "workout"), lifeboard.today, WEEKS))
  const columns = $derived(bars(shown.map(({ ride, other }) => [ ride, other ])))
  const km = $derived(shown.reduce((sum, { ride, other }) => sum + ride + other, 0))
  const workouts = $derived(shown.reduce((sum, week) => sum + week.workouts, 0))
  const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 })
</script>

{#if workouts}
  <section>
    <h2>Movimento <span>{WEEKS} semanas</span></h2>
    <p class="figure">{number.format(km)} <small>km em {count(workouts, "treino", "treinos")}</small></p>
    <svg class="chart bars" viewBox="0 0 {BARS.width} {BARS.height}" role="img"
         aria-label="Quilômetros por semana: {shown.map(({ start, ride, other }) => `${number.format(ride + other)} na de ${shortDate(start)}`).join("; ")}">
      <path d="M0 {BARS.top + BARS.plot + 0.5}H{BARS.width}" />
      {#each shown as week, i (week.start)}
        {@render column(week, columns[i]!, i)}
      {/each}
    </svg>
    <p class="key"><span class="ride">pedal</span> <span class="other">a pé e outros</span></p>
  </section>
{/if}

{#snippet column(week: typeof shown[number], bar: typeof columns[number], i: number)}
  <rect class="ride" x={bar.x} width={bar.width} y={bar.parts[0]!.y} height={bar.parts[0]!.height} />
  <rect class="other" x={bar.x} width={bar.width} y={bar.parts[1]!.y} height={bar.parts[1]!.height} />
  {#if week.ride + week.other >= 0.5}
    <text class="value" x={bar.x + bar.width / 2} y={bar.top - 4}>{number.format(week.ride + week.other)}</text>
  {/if}
  {#if (WEEKS - 1 - i) % 4 === 0}
    {#if i === 0}<text class="start" x="0" y={BARS.height - 4}>{shortDate(week.start)}</text>
    {:else if i === WEEKS - 1}<text class="end" x={BARS.width} y={BARS.height - 4}>{shortDate(week.start)}</text>
    {:else}<text x={bar.x + bar.width / 2} y={BARS.height - 4}>{shortDate(week.start)}</text>{/if}
  {/if}
{/snippet}
