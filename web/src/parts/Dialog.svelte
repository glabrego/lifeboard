<script lang="ts">
  import { onMount, type Snippet } from "svelte"

  // While it is locked, what was asked is on its way and can't be taken back.
  let { title, locked, close, children }: { title: string, locked: boolean, close: () => void, children: Snippet } = $props()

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

    // It gives the focus to the first field. Without one, the first button would get it,
    // with a ring around it.
    dialog.showModal()
    if (!dialog.querySelector("input")) dialog.focus()
    return () => {
      view?.removeEventListener("resize", fit)
      view?.removeEventListener("scroll", fit)
      // Not to a text field, which would open the keyboard.
      if (before instanceof HTMLButtonElement) before.focus()
    }
  })
</script>

<dialog class="ask" tabindex="-1" aria-labelledby="ask-title" bind:this={dialog} oncancel={(event) => { if (locked) event.preventDefault() }} onclose={close}>
  <h2 id="ask-title">{title}</h2>
  {@render children()}
</dialog>
