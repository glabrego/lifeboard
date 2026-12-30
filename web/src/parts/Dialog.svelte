<script lang="ts">
  import { onMount, type Snippet } from "svelte"

  // While it is locked, what was asked is on its way and can't be taken back.
  // On a phone, a low one is at the bottom, near the thumb.
  let { title, locked, low = false, close, children }: { title: string, locked: boolean, low?: boolean, close: () => void, children: Snippet } = $props()

  let dialog: HTMLDialogElement

  onMount(() => {
    const before = document.activeElement
    // On an iPhone the keyboard covers the page, and only this knows what is left.
    const view = window.visualViewport
    const fit = () => {
      dialog.style.setProperty("--top", `${view?.offsetTop ?? 0}px`)
      dialog.style.setProperty("--height", `${view?.height ?? innerHeight}px`)
    }
    fit()
    view?.addEventListener("resize", fit)
    view?.addEventListener("scroll", fit)

    // By itself it would give the focus to the first button, with a ring around it.
    dialog.showModal()
    ;(dialog.querySelector<HTMLElement>("input[type=text]") ?? dialog).focus()
    return () => {
      view?.removeEventListener("resize", fit)
      view?.removeEventListener("scroll", fit)
      // Not to a text field, which would open the keyboard.
      if (before instanceof HTMLButtonElement) before.focus()
    }
  })

  // Around a low one there is only what it covers.
  function outside({ target, clientX, clientY }: MouseEvent) {
    const { left, right, top, bottom } = dialog.getBoundingClientRect()
    if (low && !locked && target === dialog && (clientX < left || clientX > right || clientY < top || clientY > bottom)) close()
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class={{ ask: true, low }} onclick={outside} tabindex="-1" aria-labelledby="ask-title" bind:this={dialog} oncancel={(event) => { if (locked) event.preventDefault() }} onclose={close}>
  <h2 id="ask-title">{title}</h2>
  {#if low}<button type="button" class="round" aria-label="Fechar" disabled={locked} onclick={close}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>{/if}
  {@render children()}
</dialog>
