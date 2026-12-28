<script lang="ts">
  import { onMount, untrack } from "svelte"
  import { prefersReducedMotion } from "svelte/motion"
  import type { Attachment } from "../lib/db"
  import { size } from "../lib/files"
  import { imageUrl } from "../lib/images"
  import { router } from "../lib/router.svelte"
  import SaveButton from "./SaveButton.svelte"

  let { photos, start, close }: { photos: Attachment[], start: number, close: () => void } = $props()

  let dialog: HTMLDialogElement
  let strip: HTMLElement
  let shown = $state(untrack(() => start))
  const photo = $derived(photos[shown]!)

  onMount(() => {
    const before = document.activeElement
    dialog.showModal()
    // Otherwise the first button gets it, with a ring around it.
    dialog.focus()
    strip.scrollLeft = start * strip.clientWidth
    router.cover(() => {
      // Gives the focus back to the photo. A tap doesn't focus it on an iPhone, and
      // whatever had it would get a ring, or open the keyboard.
      dialog.close()
      if (!(before instanceof HTMLButtonElement)) (document.activeElement as HTMLElement | null)?.blur()
      close()
    })
  })

  // A swipe is only this scrolling.
  function scrolled() { shown = Math.min(Math.max(Math.round(strip.scrollLeft / strip.clientWidth), 0), photos.length - 1) }

  function show(index: number) {
    if (photos[index]) strip.scrollTo({ left: index * strip.clientWidth, behavior: prefersReducedMotion.current ? "instant" : "smooth" })
  }

  function pressed(event: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    event.preventDefault()
    show(shown + step)
  }
</script>

<!-- On the window, because the focus is lost with the button of the last photo. -->
<svelte:window onkeydown={pressed} />

<dialog class="viewer" tabindex="-1" aria-label={photos.length > 1 ? "Fotos" : "Foto"} bind:this={dialog} oncancel={(event) => { event.preventDefault(); router.uncover() }}>
  <button class="round" aria-label="Fechar" onclick={() => router.uncover()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
  <div class="strip" bind:this={strip} onscroll={scrolled}>
    {#each photos as photo (photo.id)}<img src={imageUrl(photo.digest!)} width={photo.width} height={photo.height} alt={photo.name}>{/each}
  </div>
  <div class="caption">
    {#if photos.length > 1}
      <p class="turn">
        <button class="round" aria-label="Foto anterior" disabled={shown === 0} onclick={() => show(shown - 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 6l-6 6 6 6" /></svg></button>
        <span role="status">{shown + 1} de {photos.length}</span>
        <button class="round" aria-label="Próxima foto" disabled={shown === photos.length - 1} onclick={() => show(shown + 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6l6 6-6 6" /></svg></button>
      </p>
    {/if}
    {#if photo.original}
      {#key photo.id}<SaveButton attachments={[ photo ]} label="Salvar original, {size(photo.bytes)}" />{/key}
    {:else}
      <p>O original foi apagado depois de 30 dias. Esta é a cópia pequena.</p>
    {/if}
  </div>
</dialog>
