<script lang="ts">
  import { lastDays } from "../lib/coffee"
  import { shortDate } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"

  const DAYS = 14
  const days = $derived(lastDays(lifeboard.brews, lifeboard.today, DAYS))
  const total = $derived(days.reduce((sum, day) => sum + day.brews, 0))
</script>

<section>
  <h2><a href="/cafes">Café</a> <span>{DAYS} dias</span></h2>
  <p class="figure">{total} <small>{total === 1 ? "extração" : "extrações"}</small></p>
  <ol class="days">
    {#each days as day, i (day.date)}
      <li class={{ last: i === DAYS - 1 }}>
        <span class="visually-hidden">{shortDate(day.date)}: {day.brews}</span>
        {#each { length: day.brews }}<i></i>{/each}
        {#if i === DAYS - 1 || i % 3 === 1}<b aria-hidden="true">{Number(day.date.slice(8))}</b>{/if}
      </li>
    {/each}
  </ol>
  <p class="more"><a href="/cafes">Ver todos os cafés ›</a></p>
</section>
