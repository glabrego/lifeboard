<script lang="ts">
  import { count } from "../lib/coffee"
  import { heading, shortDate } from "../lib/dates"
  import { eventsOn } from "../lib/events"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { dayPath, neighbours } from "../lib/log"
  import { doneOn, isDayOff, openTasks } from "../lib/tasks"
  import { router } from "../lib/router.svelte"
  import Card from "./Card.svelte"
  import TaskList from "./TaskList.svelte"
  import EntryText from "./EntryText.svelte"
  import Weather from "./Weather.svelte"

  let { date }: { date: string } = $props()

  const today = $derived(lifeboard.today)
  const day = $derived(lifeboard.daysByDate.get(date))
  const { before, after } = $derived(neighbours(lifeboard.days, date))
  // Today is always one step after the last day, even before the first entry.
  const next = $derived(after?.date ?? (date < today ? today : undefined))

  const open = $derived(date === today ? openTasks(lifeboard.tasks, today, isDayOff(today, day)).total : 0)
  const events = $derived(date === today ? eventsOn(lifeboard.events, today).length : 0)
  const done = $derived(date < today ? doneOn(lifeboard.tasks, date) : [])

  function choose(event: Event & { currentTarget: HTMLInputElement }) {
    const chosen = event.currentTarget.value
    if (chosen && chosen !== date) router.go(dayPath(chosen, today))
  }
</script>

<div class="around">
  {#if before}<a href={dayPath(before.date, today)} aria-label="Dia anterior, {heading(before.date, today)}">‹ {shortDate(before.date)}</a>{/if}
  <input type="date" aria-label="Ir para uma data" value={date} min={lifeboard.days[0]?.date} max={today} onchange={choose}>
  {#if next}<a href={dayPath(next, today)} aria-label="Dia seguinte, {heading(next, today)}">{shortDate(next)} ›</a>{/if}
</div>

<h1>{heading(date, today)}</h1>
{#if date === today}
  <Weather line={day?.weather} />
{:else if day?.weather}
  <p class="lead">{day.weather}</p>
{/if}

{#if date === today}
  <div class="today">
    {#if events}<a href="/calendario">{count(events, "compromisso", "compromissos")}</a>{/if}
    <a class="open-tasks" href="/tarefas">{events ? open ? count(open, "tarefa", "tarefas") : "Nenhuma tarefa" : open ? `${open} ${open === 1 ? "tarefa aberta" : "tarefas abertas"}` : "Nenhuma tarefa aberta"}</a>
  </div>
{/if}

<section aria-label="Log do dia">
  {#if day?.entries.length}
    <ol class="log">
      {#each day.entries as entry (entry.id)}
        <li id="entry-{entry.id}">
          {#if entry.time}<time datetime="{date}T{entry.time}">{entry.time}</time>{/if}
          <div>
            <EntryText text={entry.text} />
            {#each entry.cards as card, i (i)}<Card {card} />{/each}
          </div>
        </li>
      {/each}
    </ol>
  {:else}
    <p class="about">{date === today ? "Nada no log de hoje ainda." : "Nada no log deste dia."}</p>
  {/if}
</section>

{#if done.length}
  <section>
    <h2>Concluídas <span>{done.length}</span></h2>
    <TaskList tasks={done} done />
  </section>
{/if}

{#if before}
  <p class="before"><a href={dayPath(before.date, today)}>‹ {heading(before.date, today)}</a></p>
{/if}
