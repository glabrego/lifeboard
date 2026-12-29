<script lang="ts">
  import Brews from "../parts/Brews.svelte"
  import { count, fullName } from "../lib/coffee"
  import { shortDate } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"

  const coffees = $derived(lifeboard.coffees
    .map((coffee) => {
      const brews = lifeboard.brewsByCoffee.get(coffee.id) ?? []
      return { coffee, brews: brews.length, last: brews.at(-1)?.date ?? "" }
    })
    .sort((a, b) => b.last.localeCompare(a.last)))
  const problems = $derived(lifeboard.coffees.reduce((sum, coffee) => sum + coffee.problems.length, 0))
</script>

<a class="back" href="/">Início</a>
<h1>Cafés</h1>

<section>
  <ul class="rows">
    {#each coffees as { coffee, brews, last } (coffee.id)}
      <li>
        <a href="/cafes/{coffee.id}">
          <strong>{fullName(coffee)}</strong>
          <span>{coffee.roaster ?? ""}</span>
          <small>{count(brews, "extração", "extrações")}{last ? `, última em ${shortDate(last)}` : ""}</small>
        </a>
      </li>
    {/each}
  </ul>
  {#if problems}
    <p class="about">
      {count(problems, "problema", "problemas")} de leitura nas notas. O detalhe está na página do café.
    </p>
  {/if}
</section>

<Brews brews={lifeboard.brews} periods named />
