<script lang="ts">
  import { onMount, tick, untrack } from "svelte"
  import { explain, Refused, send as request } from "../lib/api"
  import { byDay, dayName, NEW, ordered, unread } from "../lib/conversations"
  import type { Channel } from "../lib/db"
  import { draftOf } from "../lib/draft.svelte"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import type { Post } from "../lib/recording.svelte"
  import Bubble from "../parts/Bubble.svelte"
  import ChannelForm from "../parts/ChannelForm.svelte"
  import ChannelMenu from "../parts/ChannelMenu.svelte"
  import ChosenFiles from "../parts/ChosenFiles.svelte"
  import CommandList from "../parts/CommandList.svelte"
  import DeleteChannel from "../parts/DeleteChannel.svelte"
  import RecordingBar from "../parts/RecordingBar.svelte"
  import Working from "../parts/Working.svelte"

  // The first message of a conversation that doesn't exist yet is sent in another way.
  let { channel, post }: { channel: Channel, post?: Post } = $props()

  const PAGE = 60
  const NEAR = 120
  // The channel never changes while this screen is open.
  const id = untrack(() => channel.id)
  const temporary = untrack(() => channel.kind === "temporary")
  const deliver: Post = untrack(() => post) ?? ((message) => lifeboard.change("POST", `/api/v1/channels/${id}/messages`, message))
  const all = $derived(ordered(lifeboard.messagesByChannel.get(id)))
  const target = Number(location.hash.match(/^#message-(\d+)$/)?.[1])

  let shown = $state(PAGE)
  // Everything from the message that was searched for.
  const first = $derived(target ? Math.min(all.findIndex((message) => message.id === target), all.length - shown) : all.length - shown)
  const days = $derived(byDay(all.slice(Math.max(first, 0))))

  const draft = draftOf(id)
  const files = draft.files
  const voice = draft.voice
  let sending = $state(false)
  let stopping = $state(false)
  let problem = $state(draft.lost.length ? `Não chegaram ao Lifeboard antes de ele fechar: ${draft.lost.join(", ")}. Escolha de novo.` : "")
  draft.lost.length = 0
  let asking = $state<"" | "rename" | "delete">("")
  let page: HTMLElement
  let list: HTMLElement
  let picker: HTMLInputElement
  let field: HTMLTextAreaElement = $state()!
  // A temporary conversation has none: what starts with "/" is text there.
  let commands: CommandList | undefined = $state()
  let atEnd = true

  const online = $derived(!lifeboard.offline && lifeboard.copy?.assistant?.online !== false)
  const started = $derived(draft.text.trim() !== "" || files.list.length > 0)
  // Without anything to send, the main button records.
  const records = $derived(!started && !voice.active)
  const ready = $derived(started && files.list.every(({ state }) => state === "there"))

  $effect(() => lifeboard.follow())

  // On an iPhone the keyboard covers the page, and only this knows its size.
  onMount(() => {
    const view = window.visualViewport
    let width = 0
    const fit = () => {
      const bar = document.querySelector("nav")
      // A column at the side takes nothing from below.
      const tabs = bar?.offsetTop ? bar.offsetHeight : 0
      page.style.top = `${view?.offsetTop ?? 0}px`
      page.style.height = `${Math.min(view?.height ?? innerHeight, innerHeight - tabs)}px`
      // Turning a tablet changes the lines of what he is writing. Not in the other times,
      // because in Safari what he reads would lose its place.
      if (width !== page.offsetWidth) grow()
      width = page.offsetWidth
      if (atEnd) toEnd()
    }
    fit()
    view?.addEventListener("resize", fit)
    view?.addEventListener("scroll", fit)
    window.addEventListener("resize", fit)
    // With the real font, what he wrote can need another line.
    document.fonts.addEventListener("loadingdone", grow)
    // The form grows with the text and the files, and takes the place from the messages.
    const shape = new ResizeObserver(() => { if (atEnd) toEnd() })
    shape.observe(list)
    return () => {
      voice.leave()
      shape.disconnect()
      view?.removeEventListener("resize", fit)
      view?.removeEventListener("scroll", fit)
      window.removeEventListener("resize", fit)
      document.fonts.removeEventListener("loadingdone", grow)
    }
  })

  const toEnd = () => { list.scrollTop = list.scrollHeight }

  // How much there is at the end to follow. What came of a suggestion doesn't count.
  const amount = $derived(all.reduce((sum, { text, speech, attachments, questions }) =>
    sum + 1 + text.length + (speech === "failed" ? 1 : 0) + questions.length + attachments.reduce((sum, { transcript }) => sum + 1 + (transcript?.length ?? 0), 0), channel.working ? 1 : 0))

  // Follows the conversation, unless he is reading something above.
  $effect(() => {
    void amount
    if (untrack(() => atEnd) && !target) tick().then(toEnd)
  })

  // What is on the screen was seen. An answer is read from its first words, so
  // the server is told again when it ends, or it would send a notification.
  let told: number | undefined
  $effect(() => {
    const tell = () => {
      const ended = all.findLast(({ author, state }) => author === "assistant" && state === "done")?.id
      if (!unread(channel, all) && ended === told || lifeboard.offline || document.hidden) return
      told = ended
      lifeboard.change("PUT", `/api/v1/channels/${id}/reading`, { message_id: ended }).catch(() => { told = undefined })
    }
    tell()
    document.addEventListener("visibilitychange", tell)
    return () => document.removeEventListener("visibilitychange", tell)
  })

  function scrolled() { atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < NEAR }

  function grow() {
    field.style.height = "auto"
    field.style.height = `${field.scrollHeight + 2}px`
  }

  function typed() {
    voice.notice = voice.problem = ""
    draft.keep()
    grow()
  }

  // The focus comes first, while an iPhone still takes it as part of the tap.
  async function write(whole: string, cursor: number) {
    draft.text = whole
    field.focus()
    await tick()
    field.setSelectionRange(cursor, cursor)
    typed()
  }

  async function showEarlier() {
    const before = list.scrollHeight - list.scrollTop
    shown += PAGE
    await tick()
    list.scrollTop = list.scrollHeight - before
  }

  async function send() {
    if (!ready || sending || lifeboard.offline) return
    sending = true
    problem = ""
    try {
      const chosen = files.list
      await deliver({ text: draft.text, key: draft.key, attachments: chosen.map(({ key }) => key) })
      draft.sent(chosen)
      if (!list) return
      atEnd = true
      await tick()
      grow()
      toEnd()
    } catch (error) {
      const missing = error instanceof Refused && error.reason === "missing_attachment"
      if (missing) files.missing()
      problem = missing ? "Não foi enviada, porque um arquivo já tinha sido apagado do Lifeboard. Isso acontece depois de um dia sem enviar." :
        lifeboard.offline ? "Não foi enviada. Ela fica guardada aqui, e você pode tentar de novo." : explain(error)
    } finally {
      sending = false
    }
  }

  function record() {
    problem = ""
    voice.start()
  }

  // It can end after he left this screen.
  async function sendVoice() {
    const sent = await voice.send(deliver)
    if (!sent || !list) return
    atEnd = true
    await tick()
    toEnd()
  }

  // They arrive as they are: nothing here resizes or converts them.
  function add(chosen: File[]) {
    problem = lifeboard.offline ? "Sem conexão, não dá para adicionar arquivos." :
      voice.active ? "Envie ou descarte o áudio antes de adicionar arquivos." : files.add(chosen)
  }

  function picked() {
    add([ ...picker.files ?? [] ])
    // Otherwise choosing the same one again wouldn't do anything.
    picker.value = ""
  }

  function pasted(event: ClipboardEvent) {
    const { files, types } = event.clipboardData!
    // A piece of a document comes as text and also as a picture of it.
    if (!files.length || (types.includes("text/html") && types.includes("text/plain"))) return
    event.preventDefault()
    add([ ...files ])
  }

  // On the whole window, because a file dropped beside it would replace Lifeboard.
  function dragged(event: DragEvent) { if (event.dataTransfer?.types.includes("Files")) event.preventDefault() }
  function dropped(event: DragEvent) {
    dragged(event)
    if (event.dataTransfer?.files.length) add([ ...event.dataTransfer.files ])
  }

  async function stop() {
    stopping = true
    problem = ""
    try { await request("POST", `/api/v1/channels/${id}/stop`) } catch (error) { problem = explain(error) } finally { stopping = false }
  }

  // With a real keyboard Enter sends. On a phone it starts a new line.
  function pressed(event: KeyboardEvent) {
    if (commands?.pressed(event)) return
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || !matchMedia("(hover: hover) and (pointer: fine)").matches) return
    event.preventDefault()
    send()
  }
</script>

<svelte:window ondragover={dragged} ondrop={dropped} />

<div class="conversation" bind:this={page}>
  <header>
    <div>
      <a class="back" href="/conversas">Conversas</a>
      <h1>{channel.name}</h1>
    </div>
    {#if id !== NEW}<ChannelMenu {channel} ask={(what) => { asking = what }} />{/if}
  </header>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="talk" bind:this={list} onscroll={scrolled} tabindex="0" role="log" aria-label="Mensagens">
    {#if temporary}<p class="about">Conversa temporária: não vira tarefa, nota nem memória, e some depois de 7 dias sem uso.</p>{/if}
    {#if first > 0}<p class="earlier"><button onclick={showEarlier}>Mostrar anteriores</button></p>{/if}
    {#each days as { date, messages } (date)}
      <h2><span>{dayName(date, lifeboard.today)}</span></h2>
      <ol>{#each messages as message (message.id)}<Bubble {message} />{/each}</ol>
    {:else}
      {#if !temporary}<p class="about">Nenhuma mensagem ainda. O que você escrever aqui chega ao Dobby.</p>{/if}
    {/each}
    {#if channel.working}<p class="working" role="status"><Working channel={id} /><i></i></p>{/if}
  </div>
  <form onsubmit={(event) => { event.preventDefault(); if (voice.active) sendVoice(); else if (records) record(); else send() }}>
    {#if problem}<p class="problem" role="alert">{problem}</p>
    {:else if voice.state === "failed"}
      <div class="failures" role="alert"><p class="problem">{voice.problem}</p><button type="button" onclick={sendVoice}>Tentar de novo</button></div>
    {:else if voice.problem}<p class="problem" role="alert">{voice.problem}</p>
    {:else if voice.notice}<p class="about" role="status">{voice.notice}</p>
    {:else if lifeboard.offline}<p class="about">Sem conexão. O que você escrever fica guardado aqui para enviar depois. Fotos, arquivos e áudios só com conexão.</p>
    {:else if !online}<p class="about">O Dobby está fora do ar. Ele recebe a mensagem quando voltar.</p>{/if}
    {#if files.list.length}<ChosenFiles {files} locked={sending} />{/if}
    <div>
      {#if !temporary}<CommandList bind:this={commands} {field} text={draft.text} {write} />{/if}
      <input type="file" multiple hidden bind:this={picker} onchange={picked}>
      {#if voice.active}
        <button type="button" class="round add" aria-label="Descartar" disabled={voice.locked} onclick={() => voice.discard()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        <RecordingBar {voice} />
      {:else}
        <button type="button" class="round add" aria-label="Adicionar fotos ou arquivos" disabled={lifeboard.offline} onclick={() => picker.click()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
      {/if}
      <textarea bind:this={field} bind:value={draft.text} hidden={voice.active} onpaste={pasted} oninput={typed} onkeydown={pressed} rows="1" placeholder="Mensagem" aria-label="Mensagem para {channel.name}" maxlength="100000"></textarea>
      {#if channel.working && records}
        <button type="button" class="round" aria-label="Parar" disabled={stopping || lifeboard.offline} onclick={stop}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8h8v8H8z" fill="currentColor" /></svg></button>
      {/if}
      <!-- The same button, so that it keeps the focus. -->
      <button class="round main" aria-label={records ? "Gravar áudio" : "Enviar"} disabled={voice.active ? voice.state === "sending" || voice.state === "failed" : lifeboard.offline || sending || (records ? voice.state === "asking" : !ready)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={records ? "M12 4a2.5 2.5 0 0 0-2.5 2.5v5a2.5 2.5 0 0 0 5 0v-5A2.5 2.5 0 0 0 12 4zM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3" : "M12 19V5M6 11l6-6 6 6"} /></svg>
      </button>
    </div>
  </form>
</div>

<!-- Outside, where the styles of the conversation don't reach them. -->
{#if asking === "rename"}<ChannelForm {channel} close={() => { asking = "" }} />
{:else if asking === "delete"}<DeleteChannel {channel} close={() => { asking = "" }} />{/if}
