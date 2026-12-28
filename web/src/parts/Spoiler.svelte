<script lang="ts">
  import type { Snippet } from "svelte"

  let { children }: { children: Snippet } = $props()

  let shown = $state(false)

  // This tap does nothing else, even inside a link or the title of a card.
  function show(event: Event) {
    event.preventDefault()
    shown = true
  }
</script>

<!-- A real button can't break over several lines. The words are there from the start, to keep their place, but nobody finds them. -->
{#if shown}
  <span class="spoiler" tabindex="-1" {@attach (words) => words.focus({ preventScroll: true })}><span>{@render children()}</span></span>
{:else}
  <span class="spoiler covered" role="button" tabindex="0" aria-label="Mostrar resposta escondida" onclick={show}
    onkeydown={(event) => { if (event.key === "Enter" || event.key === " ") show(event) }}><span>{@render children()}</span></span>
{/if}
