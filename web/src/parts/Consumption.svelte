<script lang="ts">
  import { linePoints } from "../lib/charts"
  import { shortDate } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { consumption, measured } from "../lib/measures"
  import LineChart from "./LineChart.svelte"

  const TANKS = 8
  const fillUps = $derived(measured(lifeboard.days, "fill_up"))
  const tanks = $derived(consumption(fillUps, TANKS))
  const last = $derived(fillUps.at(-1))
  const number = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1 })
  const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
</script>

{#if last && tanks.length}
  <section>
    <h2>Carro <span>{tanks.length === 1 ? "1 tanque" : `${tanks.length} tanques`}</span></h2>
    <p class="figure">{number.format(tanks.at(-1)!.value)} <small>km/L no último</small></p>
    {#if tanks.length > 1}<LineChart points={linePoints(tanks)} label="Quilômetros por litro" />{/if}
    <p class="about">
      {#if last.value.price_per_liter}{money.format(last.value.price_per_liter)} o litro em {shortDate(last.date)}{#if last.value.odometer_km}, aos {last.value.odometer_km.toLocaleString("pt-BR")} km{/if}.{/if}
    </p>
  </section>
{/if}
