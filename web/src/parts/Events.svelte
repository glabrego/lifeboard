<script module lang="ts">
  // Kept while Lifeboard is open, to come back from an event to the same list.
  let unfolded = $state(false)
</script>

<script lang="ts">
  import { dateTime, dayAndDate } from "../lib/dates"
  import { eventsOn, nextDays, timeOn, type Appointment } from "../lib/events"
  import { lifeboard } from "../lib/lifeboard.svelte"

  const DAYS = 7
  const today = $derived(lifeboard.today)
  const events = $derived(eventsOn(lifeboard.events, today))
  const next = $derived(nextDays(lifeboard.events, today, DAYS))
  const google = $derived(lifeboard.copy?.google)
</script>

{#snippet list(events: Appointment[], date: string)}
  <ul class="events">
    {#each events as event (event.id)}
      <li>
        <a href="/compromissos/{event.id}" class={{ ended: event.endsAt <= lifeboard.now }}>
          <span>{timeOn(event, date)}</span>
          <div>
            <strong>{event.title}</strong>
            <small>{[ event.location, event.calendar ].filter(Boolean).join(" · ")}</small>
          </div>
        </a>
      </li>
    {/each}
  </ul>
{/snippet}

{#if lifeboard.events.length || google?.read_at}
  <section>
    <h2>Compromissos <span>{events.length || ""}</span></h2>
    {#if google?.failing}
      <p class="about">A agenda não está atualizando{google.read_at ? `. Dados de ${dateTime(google.read_at)}` : ""}. <a href="/aparelho">Ver por quê</a></p>
    {/if}
    {#if events.length}{@render list(events, today)}{:else}<p class="about">Nenhum compromisso hoje.</p>{/if}
    {#if next.length}
      <details class="next" bind:open={unfolded}>
        <summary>Próximos {DAYS} dias</summary>
        {#each next as { date, events } (date)}
          <h3>{dayAndDate(date)} <span>{events.length}</span></h3>
          {@render list(events, date)}
        {/each}
      </details>
    {/if}
  </section>
{/if}
