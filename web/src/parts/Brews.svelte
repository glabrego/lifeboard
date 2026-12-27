<script lang="ts">
  import { brewNumbers, filterBrews, fullName, methods } from "../lib/coffee"
  import { shortDate } from "../lib/dates"
  import type { Brew } from "../lib/db"
  import { lifeboard } from "../lib/lifeboard.svelte"

  let { brews, periods = false, named = false }: { brews: Brew[], periods?: boolean, named?: boolean } = $props()

  const PERIODS = [ { days: 0, name: "Tudo" }, { days: 30, name: "30 dias" }, { days: 7, name: "7 dias" } ]
  let method = $state("")
  let days = $state(0)

  const options = $derived(methods(brews))
  const shown = $derived(filterBrews(brews, { method, days }, lifeboard.today).reverse()
    .map((brew) => ({ brew, coffee: named ? lifeboard.coffeesById.get(brew.coffee_id) : undefined })))
</script>

<section>
  <h2>Extrações <span aria-live="polite">{shown.length}</span></h2>

  {#if options.length > 1}
    <div class="filter" role="group" aria-label="Método">
      {#each [ "", ...options ] as option (option)}
        <button aria-pressed={method === option} onclick={() => { method = option }}>{option || "Todos"}</button>
      {/each}
    </div>
  {/if}
  {#if periods}
    <div class="filter" role="group" aria-label="Período">
      {#each PERIODS as period (period.days)}
        <button aria-pressed={days === period.days} onclick={() => { days = period.days }}>{period.name}</button>
      {/each}
    </div>
  {/if}

  <ul class="brews">
    {#each shown as { brew, coffee } (brew.id)}
      <li>
        <time datetime={brew.date}>{shortDate(brew.date)}</time>
        <div>
          <p><strong>{brew.method}</strong>{#if coffee}, <a href="/cafes/{coffee.id}">{fullName(coffee)}</a>{/if}</p>
          <p class="numbers">{brewNumbers(brew)}</p>
          {#if brew.result}<p class="result">{brew.result}</p>{/if}
          {#if !named && brew.setup}<p class="setup">{brew.setup}</p>{/if}
        </div>
      </li>
    {:else}
      <li class="about">Nenhuma extração com esse filtro.</li>
    {/each}
  </ul>
</section>
