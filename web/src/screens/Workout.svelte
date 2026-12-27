<script lang="ts">
  import { heading } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { dayPath } from "../lib/log"
  import { duration } from "../lib/measures"
  import { distance, KINDS, type LoggedWorkout } from "../lib/workouts"
  import Card from "../parts/Card.svelte"
  import EntryText from "../parts/EntryText.svelte"

  let { logged }: { logged: LoggedWorkout } = $props()

  const { date, title, workout, entry } = $derived(logged)
</script>

<a class="back" href="/treinos">Treinos</a>
<h1>{title}</h1>
<p class="lead">{heading(date, lifeboard.today)}{entry.time ? `, ${entry.time}` : ""}</p>

<section>
  <dl>
    {#if workout.kind !== "other"}<dt>Tipo</dt><dd>{KINDS[workout.kind]}</dd>{/if}
    {#if workout.distance_m}<dt>Distância</dt><dd>{distance(workout.distance_m)}</dd>{/if}
    {#if workout.duration_s}<dt>Tempo</dt><dd>{duration(workout.duration_s / 60)}</dd>{/if}
  </dl>
</section>

<section class="log">
  <h2>No log</h2>
  <EntryText text={entry.text} />
  {#each entry.cards as card, i (i)}<Card {card} untitled={card.kind === "route"} />{/each}
  <p class="about"><a href={dayPath(date, lifeboard.today)}>Ver o dia inteiro</a></p>
</section>
