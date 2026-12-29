<script lang="ts">
  import { hours, level, monthOf, short, type Day } from "../lib/calendar"
  import { count } from "../lib/coffee"
  import { heading } from "../lib/dates"

  // The chosen day only when it is in this week, and the month only when it is open.
  let { days, today, shown, chosen, month, choose }: { days: (Day | undefined)[], today: string, shown: boolean, chosen?: string, month?: string, choose: (day: string) => void } = $props()

  // The list moves through hundreds of days. Kept here, a change reaches only the weeks it is about.
  const marked = $derived(chosen)
  const open = $derived(month)
  const away = $derived(!shown)

  const about = ({ date, events, minutes }: Day) =>
    [ heading(date, today), minutes ? `${hours(minutes)} de compromissos` : "", events.length ? count(events.length, "compromisso", "compromissos") : "livre" ].filter(Boolean).join(", ")
</script>

<div class="week" inert={away}>
  {#each days as day, i (day?.date ?? i)}
    {#if day}
      <button data-level={level(day.minutes)} class={{ other: open && monthOf(day.date) !== open, whole: day.whole }} aria-label={about(day)}
        aria-current={day.date === today ? "date" : undefined} aria-pressed={day.date === marked} onclick={() => choose(day.date)}>
        <span>{Number(day.date.slice(8))}</span>
        {#if day.minutes}<small>{short(day.minutes)}</small>{/if}
      </button>
    {:else}<i></i>{/if}
  {/each}
</div>
