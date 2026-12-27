<script lang="ts">
  import { heading, shortDate } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { dayPath, neighbours } from "../lib/log"
  import { parseBlocks } from "../lib/markdown"
  import { router } from "../lib/router.svelte"
  import Card from "./Card.svelte"
  import Text from "./Text.svelte"

  let { date }: { date: string } = $props()

  const today = $derived(lifeboard.today)
  const day = $derived(lifeboard.daysByDate.get(date))
  const { before, after } = $derived(neighbours(lifeboard.days, date))
  // Today is always one step after the last day, even before the first entry.
  const next = $derived(after?.date ?? (date < today ? today : undefined))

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
{#if day?.weather}<p class="lead">{day.weather}</p>{/if}

<section aria-label="Log do dia">
  {#if day?.entries.length}
    <ol class="log">
      {#each day.entries as entry (entry.id)}
        <li>
          {#if entry.time}<time datetime="{date}T{entry.time}">{entry.time}</time>{/if}
          <div>
            {#each parseBlocks(entry.text) as block, i (i)}
              {#if "item" in block}<p class="item" data-depth={Math.min(block.depth, 3)}><Text text={block.item} /></p>
              {:else if "quote" in block}<blockquote><Text text={block.quote} /></blockquote>
              {:else if "code" in block}<pre>{block.code}</pre>
              {:else}<p><Text text={block.text} /></p>{/if}
            {/each}
            {#each entry.cards as card, i (i)}<Card {card} />{/each}
          </div>
        </li>
      {/each}
    </ol>
  {:else}
    <p class="about">{date === today ? "Nada no log de hoje ainda." : "Nada no log deste dia."}</p>
  {/if}
  {#if before}
    <p class="before"><a href={dayPath(before.date, today)}>‹ {heading(before.date, today)}</a></p>
  {/if}
</section>
