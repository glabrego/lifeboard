<script lang="ts">
  import { tick } from "svelte"
  import { explain, Refused } from "../lib/api"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { parseInline } from "../lib/markdown"
  import { alike, stage as stageOf, whatWasDone, type Suggestion } from "../lib/suggestions"
  import Text from "./Text.svelte"

  let { suggestion }: { suggestion: Suggestion } = $props()

  // His last tap here, with the suggestion as it was. It counts until there is news.
  let tap: { on: Suggestion, arrived?: boolean, problem?: string } | undefined = $state.raw()
  let words: HTMLElement
  let place: HTMLElement
  let height = $state(0)

  const waiting = $derived(tap !== undefined && !tap.problem && alike(tap.on, suggestion))
  const stage = $derived(waiting ? "doing" : stageOf(suggestion))
  const problem = $derived(tap?.problem && (stage === "over" || alike(tap.on, suggestion)) ? tap.problem : "")
  const again = $derived(stage === "failed" && suggestion.options.length === 1)

  async function answer(option_id: number) {
    if (stage === "doing" || lifeboard.offline) return
    // What takes the place of the buttons is never smaller, so the next ones stay under his finger.
    height = place.getBoundingClientRect().height
    const on = suggestion
    tap = { on }
    try {
      await lifeboard.change("POST", `/api/v1/questions/${on.id}/answer`, { option_id })
      tap = { on, arrived: true }
    } catch (error) {
      tap = { on, problem: error instanceof Refused && error.reason === "closed" ? "Esta sugestão já foi encerrada." : explain(error) }
      if (error instanceof Refused) lifeboard.refresh()
    }
  }

  // It can fail again, in the same way, before this device hears of the tap. The
  // copy is ready a moment before the screen.
  $effect(() => {
    if (!tap?.arrived || lifeboard.offline) return
    const timer = setTimeout(() => { tap = undefined }, 1000)
    return () => clearTimeout(timer)
  })

  // A button that goes away would take the focus with it, to the top of the page.
  $effect.pre(() => {
    void stage
    if (place?.contains(document.activeElement)) tick().then(() => { if (document.activeElement === document.body) words.focus({ preventScroll: true }) })
  })
</script>

<li class={stage}>
  <p id="suggestion-{suggestion.id}" bind:this={words} tabindex="-1"><Text text={parseInline(suggestion.text)} /></p>
  <div bind:this={place} style:min-height="{height}px">
    <div role="status">
      {#if stage === "doing"}<p class="chosen">Fazendo…</p>
      {:else if stage === "done"}<p class="chosen">✓ {whatWasDone(suggestion)}</p>
      {:else}
        {#if stage === "over"}<p class="chosen">Não vale mais</p>{/if}
        {#if problem}<p class="problem">{problem}</p>
        {:else if stage === "failed"}<p class="problem">{suggestion.result || "Não deu certo."}</p>{/if}
      {/if}
    </div>
    {#if stage === "open" || stage === "failed"}
      <div class="choices">
        {#each suggestion.options as { id, label, style } (id)}
          <button class={{ main: style === "primary" }} aria-describedby="suggestion-{suggestion.id}" disabled={lifeboard.offline} onclick={() => answer(id)}>{again ? "Tentar de novo" : label}</button>
        {/each}
      </div>
    {/if}
  </div>
</li>
