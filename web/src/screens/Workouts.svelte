<script module lang="ts">
  import type { Workout } from "../lib/db"

  // Kept while Lifeboard is open, to come back from a workout to the same list.
  let kind = $state<Workout["kind"] | "">("")
</script>

<script lang="ts">
  import { monthName, shortDate } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { byMonth, kinds, KINDS, totals } from "../lib/workouts"

  const options = $derived(kinds(lifeboard.workouts))
  // A kind may disappear from the log while it is chosen.
  const chosen = $derived(kind && options.includes(kind) ? kind : "")
  const shown = $derived(lifeboard.workouts.filter(({ workout }) => !chosen || workout.kind === chosen))
</script>

<a class="back" href="/">Início</a>
<h1>Treinos</h1>

{#if options.length > 1}
  <div class="filter" role="group" aria-label="Tipo de treino">
    {#each [ "", ...options ] as const as option (option)}
      <button aria-pressed={chosen === option} onclick={() => { kind = option }}>{option ? KINDS[option] : "Todos"}</button>
    {/each}
  </div>
{/if}
<p class="about total" aria-live="polite">
  {shown.length} {shown.length === 1 ? "treino" : "treinos"}{shown.length ? `: ${totals(shown.map(({ workout }) => workout))}` : ""}
</p>

{#each byMonth(shown) as { month, workouts } (month)}
  <section>
    <h2>{monthName(month)} <span>{totals(workouts.map(({ workout }) => workout))}</span></h2>
    <ul class="rows">
      {#each workouts as { id, date, title, workout } (id)}
        <li>
          <a href="/treinos/{id}">
            <strong>{title}</strong>
            <span><time datetime={date}>{shortDate(date)}</time></span>
            <small>{totals([ workout ])}</small>
          </a>
        </li>
      {/each}
    </ul>
  </section>
{/each}
