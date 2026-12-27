<script lang="ts">
  import { shortDate } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { noteUrl } from "../lib/markdown"
  import { currentBook, duration, measured } from "../lib/measures"

  const reading = $derived(currentBook(measured(lifeboard.days, "reading")))
</script>

{#if reading}
  <section>
    <h2>Leitura <span>{reading.percent === 100 ? "terminado em" : "última vez em"} {shortDate(reading.date)}</span></h2>
    <p class="figure">{reading.percent}% <small>lido</small></p>
    <progress max="100" value={reading.percent} aria-label="Progresso da leitura">{reading.percent}%</progress>
    <p class="about">
      <a href={noteUrl(lifeboard.copy?.vault ?? "", reading.book)}>{reading.book}</a>{#if reading.minutes}, {duration(reading.minutes)} de leitura registrada{/if}.
    </p>
  </section>
{/if}
