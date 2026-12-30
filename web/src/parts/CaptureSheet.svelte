<script lang="ts">
  import { onMount, tick } from "svelte"
  import { capture, type Place } from "../lib/capture.svelte"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { router } from "../lib/router.svelte"
  import { writing } from "../lib/writing.svelte"
  import ChosenFiles from "./ChosenFiles.svelte"
  import RecordingBar from "./RecordingBar.svelte"
  import Voice from "./Voice.svelte"

  const PLACES: { place: Place, name: string, about: string, icon: string }[] = [
    { place: "new", name: "Nova conversa", about: "temporária", icon: "M4 5h16v11H10l-4 4v-4H4z" },
    { place: "channel", name: "Canal", about: "escolher", icon: "M7 10l5 5 5-5" },
    { place: "task", name: "Tarefa", about: "no vault", icon: "M4 6l1.5 1.5L8 5M4 12.5 5.5 14 8 11.5M4 19l1.5 1.5L8 18M11.5 6.5H20M11.5 13H20M11.5 19.5H20" },
    { place: "event", name: "Evento", about: "na agenda", icon: "M12 4.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM12 8v4.3l2.8 1.7" }
  ]
  // With the formats of the camera, because an iPhone would convert them, and lose
  // what the assistant needs. See docs/decisions/0026.
  const PHOTOS = "image/*,image/heic,image/heif,video/*"

  const { draft } = capture
  const { files, voice } = draft
  let dialog: HTMLDialogElement
  let field: HTMLTextAreaElement
  let photos: HTMLInputElement
  let others: HTMLInputElement
  let box: HTMLElement
  let choice: HTMLElement | undefined = $state()
  let listing = $state(false)

  const started = $derived(draft.text.trim() !== "" || files.list.length > 0)
  const coming = $derived(files.list.some(({ state }) => state !== "there"))
  const action = $derived(lifeboard.offline ? "Sem conexão" : capture.sending ? "Enviando…" : { new: "Enviar", channel: "Enviar", task: "Criar tarefa", event: "Criar evento" }[capture.place])

  // What he recorded is still only here.
  let recorded = $state("")
  $effect(() => {
    if (!voice.upload) return
    const address = recorded = URL.createObjectURL(voice.upload.file!)
    return () => { recorded = ""; URL.revokeObjectURL(address) }
  })

  onMount(() => {
    const before = document.activeElement
    const view = window.visualViewport
    // The keyboard of an iPhone covers the page, and only this knows its size.
    const fit = () => {
      dialog.style.top = `${view?.offsetTop ?? 0}px`
      dialog.style.height = `${view?.height ?? innerHeight}px`
    }
    fit()
    view?.addEventListener("resize", fit)
    view?.addEventListener("scroll", fit)

    dialog.showModal()
    if (voice.active) dialog.focus()
    else field.focus({ preventScroll: true })
    grow()
    router.cover(() => {
      dialog.close()
      // An iPhone doesn't focus the button with a tap, and what had the focus before
      // would open the keyboard.
      if (!(before instanceof HTMLButtonElement)) (document.activeElement as HTMLElement | null)?.blur()
      capture.shown = false
    })
    return () => {
      voice.leave("closed")
      view?.removeEventListener("resize", fit)
      view?.removeEventListener("scroll", fit)
    }
  })

  // Tries again every second, so that the button comes back with the connection.
  $effect(() => { if (lifeboard.offline) return lifeboard.follow() })

  // Another screen was opened under it, for example by a notification.
  const path = router.path
  $effect(() => { if (router.path !== path) capture.shown = false })

  function grow() {
    field.style.height = "auto"
    field.style.height = `${field.scrollHeight}px`
  }

  function typed() {
    voice.notice = voice.problem = capture.problem = ""
    draft.keep()
    grow()
  }

  function submit() {
    if (!started && !voice.active) return field.focus()
    capture.send()
  }

  function pressed(event: KeyboardEvent) {
    if (!writing.sends(event)) return
    event.preventDefault()
    // As the button, which waits for the files.
    if (!coming) submit()
  }

  // They arrive as they are, as in a conversation.
  function add(chosen: File[]) {
    if (capture.sending) return
    capture.problem = lifeboard.offline ? "Sem conexão, não dá para adicionar arquivos." :
      voice.active ? "Envie ou descarte o áudio antes de adicionar arquivos." : files.add(chosen)
  }

  function picked({ currentTarget }: Event & { currentTarget: HTMLInputElement }) {
    add([ ...currentTarget.files ?? [] ])
    // Otherwise choosing the same one again wouldn't do anything.
    currentTarget.value = ""
  }

  function pick(input: HTMLInputElement) {
    if (voice.active) add([])
    else input.click()
  }

  function pasted(event: ClipboardEvent) {
    const { files, types } = event.clipboardData!
    // A piece of a document comes as text and also as a picture of it.
    if (!files.length || (types.includes("text/html") && types.includes("text/plain"))) return
    event.preventDefault()
    add([ ...files ])
  }

  // Not for the conversation that may be under the sheet.
  function dragged(event: DragEvent) {
    event.stopPropagation()
    if (event.dataTransfer?.types.includes("Files")) event.preventDefault()
  }
  function dropped(event: DragEvent) {
    dragged(event)
    if (event.dataTransfer?.files.length) add([ ...event.dataTransfer.files ])
  }

  // The buttons take the place of each other, and the focus would be lost.
  async function focusOn(selector: string) {
    await tick()
    const next = box.querySelector<HTMLElement>(selector)
    if (dialog.open) (next ?? field).focus({ preventScroll: true })
  }

  async function record() {
    capture.problem = started ? "Um áudio vai sozinho. Envie ou apague o que está aqui antes de gravar." : ""
    if (started) return
    await voice.start()
    if (voice.active) focusOn(".stop")
  }

  async function stop() {
    await voice.stop()
    focusOn(".voice button")
  }

  function discard() {
    voice.discard()
    capture.problem = ""
    focusOn("textarea")
  }

  async function list() {
    listing = true
    capture.problem = ""
    await tick()
    choice?.scrollIntoView({ block: "nearest" })
  }

  function choose(id: number) {
    capture.choose(id)
    capture.problem = ""
    listing = false
    dialog.querySelector<HTMLElement>("input[value=channel]")!.focus({ preventScroll: true })
  }

  // A text selected with the mouse can end outside, and that isn't a tap.
  let outside = false
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="capturing" tabindex="-1" aria-labelledby="capturing" bind:this={dialog} ondragover={dragged} ondrop={dropped}
  onpointerdown={({ target }) => { outside = target === dialog }} onclick={({ target }) => { if (outside && target === dialog) capture.close() }}
  oncancel={(event) => { if (event.target === dialog) { event.preventDefault(); capture.close() } }} onclose={() => capture.close()}>
  <form onsubmit={(event) => { event.preventDefault(); submit() }}>
    <header>
      <h2 id="capturing">Capturar</h2>
      <button type="button" class="round" aria-label="Fechar" onclick={() => capture.close()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
    </header>
    <div class="capture-body">
      <div class="capture-box" bind:this={box}>
        <textarea bind:this={field} bind:value={draft.text} hidden={voice.active} readonly={capture.sending} oninput={typed} onpaste={pasted} onkeydown={pressed} rows="2" placeholder="O que você quer guardar ou perguntar?" aria-label="O que você quer guardar ou perguntar?" maxlength="100000"></textarea>
        {#if voice.upload && recorded}
          <Voice file={{ id: 0, original: true, ...voice.upload.voice! }} src={recorded} />
        {:else if voice.active}
          <div class="capture-voice">
            <button type="button" class="round stop" aria-label="Parar gravação" disabled={voice.state !== "recording"} onclick={stop}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8h8v8H8z" fill="currentColor" /></svg></button>
            <RecordingBar {voice} />
          </div>
        {/if}
        {#if files.list.length}<ChosenFiles {files} locked={capture.sending} />{/if}
        <input type="file" accept={PHOTOS} multiple hidden bind:this={photos} onchange={picked}>
        <input type="file" multiple hidden bind:this={others} onchange={picked}>
        <div class="capture-tools">
          <button type="button" class="round" aria-label="Adicionar fotos" disabled={lifeboard.offline || capture.sending} onclick={() => pick(photos)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v13H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9.5h.01" /></svg></button>
          <button type="button" class="round" aria-label="Adicionar arquivos" disabled={lifeboard.offline || capture.sending} onclick={() => pick(others)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h7l4 4V20.5H7zM14 3.5v4h4" /></svg></button>
          {#if voice.active}
            <button type="button" class="round" aria-label="Descartar áudio" disabled={capture.sending} onclick={discard}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
          {:else}
            <button type="button" class="round" aria-label="Gravar áudio" disabled={lifeboard.offline || capture.sending || voice.state === "asking"} onclick={record}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4a2.5 2.5 0 0 0-2.5 2.5v5a2.5 2.5 0 0 0 5 0v-5A2.5 2.5 0 0 0 12 4zM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3" /></svg></button>
          {/if}
        </div>
      </div>
      <fieldset class="places" disabled={capture.sending}>
        <legend>Para onde vai</legend>
        {#each PLACES as { place, name, about, icon } (place)}
          {const chosen = $derived(place === "channel" ? capture.channel : undefined)}
          <label>
            <!-- A tap on the one that is already chosen opens the list again. -->
            <input type="radio" name="place" value={place} bind:group={capture.place} onclick={() => { if (place === "channel") list(); else listing = false }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>
            <span>{chosen?.name ?? name} <small>{chosen ? "canal" : about}</small></span>
          </label>
        {/each}
      </fieldset>
      {#if listing}
        <div class="filter" role="group" aria-label="Canais" bind:this={choice}>
          {#each capture.channels as { id, name } (id)}<button type="button" aria-pressed={id === capture.channel?.id} onclick={() => choose(id)}>{name}</button>{/each}
        </div>
      {/if}
    </div>
    {#if capture.problem || voice.problem}<p class="problem" role="alert">{capture.problem || voice.problem}</p>
    {:else if voice.notice}<p class="about" role="status">{voice.notice}</p>
    {:else if lifeboard.offline}<p class="about">Sem conexão. O que você escrever fica guardado aqui para enviar depois. Fotos, arquivos e áudios só com conexão.</p>
    {:else if lifeboard.copy?.assistant?.online === false}<p class="about">O Dobby está fora do ar. Ele recebe quando voltar.</p>{/if}
    <button class="main" disabled={lifeboard.offline || coming} aria-busy={capture.sending}>{action}</button>
  </form>
</dialog>
