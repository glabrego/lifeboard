<script lang="ts">
  import Brews from "../parts/Brews.svelte"
  import LineChart from "../parts/LineChart.svelte"
  import { fullName, grindPoints } from "../lib/coffee"
  import type { Coffee } from "../lib/db"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { noteUrl } from "../lib/markdown"

  let { coffee }: { coffee: Coffee } = $props()

  const brews = $derived(lifeboard.brewsByCoffee.get(coffee.id) ?? [])
  const charts = $derived([ ...Map.groupBy(brews, (brew) => brew.method) ]
    .map(([ method, brews ]) => ({ method, points: grindPoints(brews) }))
    .filter(({ points }) => points.length))
  const problems = $derived(coffee.problems
    .map(({ line, reason }) => line ? `linha ${line}, ${reason}` : reason).join("; "))
</script>

<a class="back" href="/cafes">Cafés</a>
<h1>{fullName(coffee)}</h1>
{#if coffee.roaster}<p class="lead">{coffee.roaster}</p>{/if}
{#if problems}<p class="notice">Parte da nota não pôde ser lida: {problems}.</p>{/if}

<section>
  <dl>
    {#each coffee.details as [ label, value ] (label)}
      <dt>{label}</dt>
      <dd>{value}</dd>
    {/each}
  </dl>
  <p class="about"><a href={noteUrl(lifeboard.copy?.vault ?? "", coffee.note)}>Abrir a nota no Obsidian</a></p>
</section>

{#each charts as { method, points } (method)}
  <section>
    <h2>{method} <span>cliques por extração</span></h2>
    <LineChart {points} label="Cliques por extração" />
  </section>
{/each}

<Brews {brews} />
