<script lang="ts">
  import { flushSync, onMount, untrack, type Snippet } from "svelte"
  import { hours, monthOf, weeksOf, type Day } from "../lib/calendar"
  import { CalendarScroll, type Parts } from "../lib/calendar-scroll.svelte"
  import { calendar } from "../lib/calendar-view"
  import { daysBefore, heading, monthName } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { router } from "../lib/router.svelte"
  import Events from "./Events.svelte"
  import Week from "./Week.svelte"

  let { days, links, notices, bottom }: { days: Day[], links: Snippet, notices: Snippet, bottom: Snippet } = $props()

  const WEEK = [ "D", "S", "T", "Q", "Q", "S", "S" ]
  const SHOWN = 6 // As many weeks as a month can have, so that it always has the same height.
  const LOW = 480 // A phone lying down has no room for the month and the list.

  // The list has hundreds of days, and drawing them all delays the tap that opens it. The
  // ones around come first, and then the others, a few at a time and never while it moves.
  const [ BEFORE, AFTER, MORE ] = [ 21, 42, 50 ]

  const today = $derived(lifeboard.today)
  const weeks = $derived(weeksOf(days))
  const weekOf = $derived(new Map(weeks.flatMap((week, i) => week.map((day) => [ day?.date, i ]))))

  const parts: Partial<Parts> = {}
  // An event from the search can be out of the days that are known.
  const opened = untrack(() => days.findLast(({ date }) => date <= (calendar.place?.day ?? today)) ?? days[0]!).date
  const EVERY = { from: "0000", to: "9999" }
  let drawn = $state.raw({ from: daysBefore(opened, BEFORE), to: daysBefore(opened, -AFTER) })
  const list = $derived(days.filter(({ date }) => date >= drawn.from && date <= drawn.to))
  const complete = $derived(list.length === days.length)
  const scroll = new CalendarScroll(parts as Parts, {
    get all() { return days },
    get days() { return list },
    complete() { flushSync(() => { drawn = EVERY }) }
  }, (place) => { calendar.place = place })

  const day = $derived(scroll.day || (calendar.place?.day ?? today))
  const month = $derived(monthOf(day))
  const folded = $derived(scroll.range > 0 && scroll.folded)
  // From the whole month to the week of the day.
  const part = $derived(scroll.range ? scroll.closed / scroll.range : 0)
  const first = $derived(Math.max(0, Math.min(weekOf.get(`${month}-01`) ?? 0, weeks.length - SHOWN)))
  const week = $derived(weekOf.get(day) ?? first)

  const shown = (i: number) => folded ? i === week : i >= first && i < first + SHOWN

  const title = (date: string) => {
    const name = heading(date, today).replace("-feira", "")
    return date === today ? `Hoje, ${name.toLowerCase()}` : name
  }

  onMount(() => {
    const stops = [ scroll.start(calendar.place ?? { day: today, offset: 0, folded: innerHeight < LOW }), router.placesItself(() => scroll.reset(lifeboard.today)) ]
    const more = () => {
      if (!scroll.moving) drawn = { from: daysBefore(drawn.from, MORE), to: daysBefore(drawn.to, -MORE) }
      if (complete) drawn = EVERY // Also the ones that come at midnight.
      else drawing = setTimeout(more, 50)
    }
    // After the screen has come in.
    let drawing = setTimeout(more, 350)
    return () => {
      clearTimeout(drawing)
      for (const stop of stops) stop()
    }
  })
  // The list was drawn again, and what he was reading stays where it is.
  $effect(() => { if (list) untrack(() => scroll.stay()) })
</script>

<h1 class="visually-hidden">Calendário</h1>
<div class="calendar">
  <header bind:this={parts.header}>
    <div class="calendar-top">
      <div class="turn-month">
        <h2 aria-live="polite">
          <button aria-expanded={scroll.range ? !folded : undefined} disabled={!scroll.range} onclick={() => scroll.fold(!folded)}>
            {monthName(month).split(" ")[0]} {#if month.slice(0, 4) !== today.slice(0, 4)}<small>{month.slice(0, 4)}</small>{/if}
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5l6 6 6-6" /></svg>
          </button>
        </h2>
        <button class="round" aria-label={folded ? "Semana anterior" : "Mês anterior"} onclick={() => scroll.turn(-1, today)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6" /></svg></button>
        <button class="round" aria-label={folded ? "Próxima semana" : "Próximo mês"} onclick={() => scroll.turn(1, today)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6" /></svg></button>
        <button onclick={() => scroll.reset(today)}>Hoje</button>
        {@render links()}
      </div>
      {@render notices()}
      <div class="weekdays" aria-hidden="true">{#each WEEK as name, i (i)}<b>{name}</b>{/each}</div>
    </div>
    <!-- Every gesture on it has a button above. -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="sheet" style:transform="translate3d(0, {-scroll.closed}px, 0)"
      onpointerdown={scroll.grab} onpointermove={scroll.drag} onpointerup={(event) => scroll.drop(event, today)} onpointercancel={(event) => scroll.drop(event, today)}>
      <div class={{ weeks: true, slides: scroll.slides }} bind:this={parts.weeks} style:transform="translate3d(0, {scroll.closed - (first + (week - first) * part) * scroll.row}px, 0)">
        {#each weeks as days, i (i)}
          <Week {days} {today} shown={shown(i)} chosen={i === week ? day : undefined} month={!folded && shown(i) ? month : undefined} choose={(date) => { if (!scroll.justDragged) scroll.goTo(date) }} />
        {/each}
      </div>
      <!-- Goes down inside the sheet as it folds, so its edge never passes over the week that stays. -->
      <div class="legend" bind:this={parts.legend} style:transform="translate3d(0, {part * scroll.space}px, 0)">
        <p class="heat" aria-hidden="true" style:opacity={Math.max(0, 1 - part * 5)}>livre {#each { length: 5 }, i}<i data-level={i}></i>{/each} 7h ou mais <span class="whole">dia todo</span></p>
      </div>
    </div>
  </header>
  <div class="agenda">
    <div bind:this={parts.list}>
      {#each list as { date, events, minutes } (date)}
        <section class={{ free: !events.length, now: date === today }}>
          <h3>{title(date)} <span>{minutes ? hours(minutes) : events.length ? "" : "livre"}</span></h3>
          {#if events.length}<Events {events} {date} />{/if}
        </section>
      {/each}
    </div>
    <div class="end" bind:this={parts.end}>
      {#if complete}
        <p>O Lifeboard lê até aqui, uns seis meses à frente.</p>
        {@render bottom()}
      {/if}
    </div>
  </div>
</div>
