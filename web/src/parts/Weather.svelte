<script lang="ts">
  import { dateTime } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { heavy, hourOf, nextHours, rain } from "../lib/weather"

  // The weather line of the day, for when there is no forecast.
  let { line }: { line: string | null | undefined } = $props()

  const forecast = $derived(lifeboard.copy?.forecast)
  const hours = $derived(nextHours(forecast, lifeboard.now))
  const mm = (amount: number) => amount.toLocaleString("pt-BR", { maximumFractionDigits: 1 })
</script>

{#if forecast && hours[0]}
  <details class="weather">
    <summary>{forecast.city}, {Math.round(hours[0].temperature)}° · {rain(hours)}</summary>
    <ol class="rain">
      {#each hours as hour, i (hour.starts_at)}
        <li class={{ heavy: heavy(hour) }}>
          <i style:height="{hour.chance}%"></i>
          {#if i % 3 === 0}<b aria-hidden="true">{hourOf(hour.starts_at)}h</b>{/if}
          <span class="visually-hidden">{hourOf(hour.starts_at)}h: {hour.chance}% de chance de chuva, {mm(hour.mm)} mm, {Math.round(hour.temperature)}°</span>
        </li>
      {/each}
    </ol>
    <p class="about">
      A altura é a chance de chuva, e as barras escuras são de chuva mais forte.
      <a href="https://open-meteo.com/">Open-Meteo</a>{#if forecast.read_at}, {dateTime(forecast.read_at)}{/if}
    </p>
  </details>
{:else if line}
  <p class="lead">{line}</p>
{/if}
