<script lang="ts">
  import { bars, BARS } from "../lib/charts"
  import { count } from "../lib/coffee"
  import { shortDate } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { duration, measured, weeks } from "../lib/measures"

  const WEEKS = 13
  let measure = $state<"km" | "minutes">("km")

  const shown = $derived(weeks(measured(lifeboard.days, "workout"), lifeboard.today, WEEKS))
  const columns = $derived(bars(shown.map((week) => [ week[measure].ride, week[measure].other ])))
  const workouts = $derived(shown.reduce((sum, week) => sum + week.workouts, 0))
  const total = (measure: "km" | "minutes") => shown.reduce((sum, week) => sum + week[measure].ride + week[measure].other, 0)

  const whole = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 })
  const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 })

  // Hours with a decimal, because "10h05" is wider than a bar.
  const values = $derived(shown.map((week) => {
    const value = week[measure].ride + week[measure].other
    const text = measure === "km" ? whole.format(value) : decimal.format(value / 60)
    return text === "0" ? "" : text
  }))
  const description = $derived(shown.map((week) => {
    const value = week[measure].ride + week[measure].other
    return `${measure === "km" ? `${whole.format(value)} km` : duration(value)} na de ${shortDate(week.start)}`
  }).join("; "))
</script>

{#if lifeboard.workouts.length}
  <section>
    <h2><a href="/treinos">Movimento</a> <span>{WEEKS} semanas</span></h2>
    {#if workouts}{@render chart()}{:else}<p class="about">Nenhum treino no período.</p>{/if}
    <p class="more"><a href="/treinos">Ver todos os treinos ›</a></p>
  </section>
{/if}

{#snippet chart()}
  <p class="figure">
    {whole.format(total("km"))} <small>km em</small> {duration(total("minutes"))}
  </p>
  <div class="filter" role="group" aria-label="Medida das barras">
    <button aria-pressed={measure === "km"} onclick={() => { measure = "km" }}>Distância</button>
    <button aria-pressed={measure === "minutes"} onclick={() => { measure = "minutes" }}>Tempo</button>
  </div>
  <svg class="chart bars" viewBox="0 0 {BARS.width} {BARS.height}" role="img" aria-label="Por semana: {description}">
    <path d="M0 {BARS.top + BARS.plot + 0.5}H{BARS.width}" />
    {#each shown as week, i (week.start)}
      {@render column(week.start, columns[i]!, values[i]!, i)}
    {/each}
  </svg>
  <p class="key">
    <span class="ride">pedal</span> <span class="other">a pé e outros</span>
    <em>{measure === "km" ? "km" : "horas"} por semana</em>
  </p>
  <p class="about">{count(workouts, "treino", "treinos")} no período.</p>
{/snippet}

{#snippet column(start: string, bar: typeof columns[number], value: string, i: number)}
  <rect class="ride" x={bar.x} width={bar.width} y={bar.parts[0]!.y} height={bar.parts[0]!.height} />
  <rect class="other" x={bar.x} width={bar.width} y={bar.parts[1]!.y} height={bar.parts[1]!.height} />
  {#if value}<text class="value" x={bar.x + bar.width / 2} y={bar.top - 4}>{value}</text>{/if}
  {#if (WEEKS - 1 - i) % 4 === 0}
    {#if i === 0}<text class="start" x="0" y={BARS.height - 4}>{shortDate(start)}</text>
    {:else if i === WEEKS - 1}<text class="end" x={BARS.width} y={BARS.height - 4}>{shortDate(start)}</text>
    {:else}<text x={bar.x + bar.width / 2} y={BARS.height - 4}>{shortDate(start)}</text>{/if}
  {/if}
{/snippet}
