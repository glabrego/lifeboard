<script lang="ts">
  import { brewNumbers, fullName, lastDays } from "../lib/coffee"
  import { heading, shortDate } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"

  const DAYS = 14
  const days = $derived(lastDays(lifeboard.brews, lifeboard.today, DAYS))
  const total = $derived(days.reduce((sum, day) => sum + day.brews, 0))
  const last = $derived(lifeboard.brews.at(-1))
  const coffee = $derived(last && lifeboard.coffeesById.get(last.coffee_id))
</script>

<h1>{heading(lifeboard.today)}</h1>

<section>
  <h2><a href="/cafes">Café</a> <span>{DAYS} dias</span></h2>
  {#if last}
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
    <p class="about">
      A última foi {last.method}{#if coffee}{" "}com o <a href="/cafes/{coffee.id}">{fullName(coffee)}</a>{/if},
      em {shortDate(last.date)}.
    </p>
    <p class="numbers">{brewNumbers(last)}</p>
    {#if last.result}<p class="result">{last.result}</p>{/if}
  {:else}
    <p class="about">Nenhuma extração lida do vault ainda.</p>
  {/if}
</section>
