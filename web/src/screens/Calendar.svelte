<script lang="ts">
  import { calendar } from "../lib/calendar.svelte"
  import { dayOf, hours, known, level, monthOf, short, weeksOf, type Day } from "../lib/calendar"
  import { count } from "../lib/coffee"
  import { dateTime, heading, monthName } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import Events from "../parts/Events.svelte"

  const WEEK = [ "D", "S", "T", "Q", "Q", "S", "S" ]
  const today = $derived(lifeboard.today)
  const google = $derived(lifeboard.copy?.google)
  const month = $derived(calendar.month(today))
  const range = $derived(known(lifeboard.events, today))
  const days = $derived(weeksOf(month).map((date) => dayOf(lifeboard.events, date)))
  const chosen = $derived(dayOf(lifeboard.events, calendar.day(today)))

  const about = ({ date, events, minutes }: Day) =>
    [ heading(date, today), minutes ? `${hours(minutes)} de compromissos` : "", events.length ? count(events.length, "compromisso", "compromissos") : "livre" ].filter(Boolean).join(", ")
</script>

<h1>Calendário</h1>
{#if lifeboard.events.length || google?.read_at}
  {#if google?.failing}
    <p class="about total">A agenda não está atualizando{google.read_at ? `. Dados de ${dateTime(google.read_at)}` : ""}. <a href="/aparelho">Ver por quê</a></p>
  {/if}
  <div class="calendar">
    <div>
      <div class="turn-month">
        <h2 aria-live="polite">{monthName(month)}</h2>
        <button onclick={() => calendar.reset()}>Hoje</button>
        <button class="round" aria-label="Mês anterior" disabled={month <= monthOf(range.first)} onclick={() => calendar.turn(-1, today)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6" /></svg></button>
        <button class="round" aria-label="Próximo mês" disabled={month >= monthOf(range.last)} onclick={() => calendar.turn(1, today)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6" /></svg></button>
      </div>
      <div class="month">
        {#each WEEK as name, i (i)}<b aria-hidden="true">{name}</b>{/each}
        {#each days as day (day.date)}
          <button data-level={level(day.minutes)} class={{ other: monthOf(day.date) !== month, whole: day.whole }} aria-label={about(day)}
            aria-current={day.date === today ? "date" : undefined} aria-pressed={day.date === chosen.date}
            disabled={day.date < range.first || day.date > range.last} onclick={() => calendar.choose(day.date)}>
            <span>{Number(day.date.slice(8))}</span>
            {#if day.minutes}<small>{short(day.minutes)}</small>{/if}
          </button>
        {/each}
      </div>
      <p class="heat" aria-hidden="true">livre {#each { length: 5 }, i}<i data-level={i}></i>{/each} 7h ou mais <span class="whole">dia todo</span></p>
    </div>
    <section aria-live="polite">
      <h2>{chosen.date === today ? `Hoje, ${heading(today).toLowerCase()}` : heading(chosen.date, today)} <span>{chosen.events.length || ""}</span></h2>
      {#if chosen.minutes}<p class="taken">{hours(chosen.minutes)} de compromissos</p>{/if}
      {#if chosen.events.length}<Events events={chosen.events} date={chosen.date} />{:else}<p class="taken">Nenhum compromisso.</p>{/if}
    </section>
  </div>
{:else}
  <p>Seus compromissos aparecem aqui quando você conecta o Google Agenda.</p>
  <p class="actions"><a href="/aparelho">Conectar em Aparelho</a></p>
{/if}
