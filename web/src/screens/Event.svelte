<script lang="ts">
  import { calendar } from "../lib/calendar.svelte"
  import { period, type Appointment } from "../lib/events"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import EntryText from "../parts/EntryText.svelte"
  import EventForm from "../parts/EventForm.svelte"

  let { event }: { event: Appointment } = $props()

  let editing = $state(false)
</script>

<!-- An event can also be opened from the search. -->
<a class="back" href="/calendario" onclick={() => calendar.showDayOf(event, lifeboard.today)}>Calendário</a>
<h1>{event.title}</h1>
<p class="lead">{period(event, lifeboard.today)}</p>

{#if editing}
  <EventForm {event} close={() => { editing = false }} />
{:else}
  <section>
    <dl>
      {#if event.location}
        <dt>Lugar</dt>
        <dd>{#if /^https?:\/\/\S+$/.test(event.location)}<a href={event.location} target="_blank" rel="noreferrer">{event.location}</a>{:else}{event.location}{/if}</dd>
      {/if}
      <dt>Agenda</dt><dd>{event.calendar}</dd>
      {#if event.repeats}<dt>Repete</dt><dd>Sim</dd>{/if}
    </dl>
    {#if event.busy}<p class="about">Esta agenda só mostra os horários ocupados. O resto é você quem escreve, e fica só no Lifeboard.</p>{/if}
  </section>
  {#if event.note}
    <section class="log">
      <h2>Nota</h2>
      <EntryText text={event.note} />
    </section>
  {/if}
  <section>
    <button disabled={lifeboard.offline} onclick={() => { editing = true }}>Editar</button>
    {#if lifeboard.offline}<p class="about">Para editar, é preciso ter conexão.</p>{/if}
  </section>
{/if}
