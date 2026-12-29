<script lang="ts">
  import { untrack } from "svelte"
  import { capture, type Notice } from "../lib/capture.svelte"
  import { outcome, type Outcome } from "../lib/captured"
  import { conversationPath } from "../lib/conversations"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { router } from "../lib/router.svelte"

  let { notice }: { notice: Notice } = $props()

  // In ms.
  const LONG = 120_000
  const READ = 10_000
  // In px.
  const SWIPE = 70

  const what = untrack(() => notice.what)
  const made = what.kind === "made" ? what : undefined
  const messages = $derived(made && lifeboard.messagesByChannel.get(made.channel) || [])
  const working = $derived(lifeboard.channels.find(({ id }) => id === made?.channel)?.working ?? false)

  // What the assistant said before it took this one is about another.
  let before = $state(0)
  $effect(() => {
    if (messages.some(({ id, state }) => id === made!.message && state === "waiting")) before = Math.max(...messages.map(({ id }) => id))
  })
  // Once it is done, what else is said there isn't about this.
  let done: Outcome | undefined = $state.raw()
  const now = $derived(done ?? (made && outcome(made.message, messages, working, before)))
  $effect(() => { if (now?.stage === "done") done = now })

  let late = $state(false)
  $effect(() => {
    if (!made || done || late) return
    const timer = setTimeout(() => { late = true }, LONG)
    // Holds a request to the server, so only while an answer is about to come. After
    // that, it arrives with the update of every minute.
    const stop = lifeboard.follow()
    return () => { clearTimeout(timer); stop() }
  })

  let focused = $state(false)
  $effect(() => {
    if (!(done || what.kind === "sent") || focused || capture.shown) return
    const timer = setTimeout(leave, READ)
    return () => clearTimeout(timer)
  })

  const title = $derived(
    what.kind === "sent" ? `Enviado para ${what.name}` : what.kind === "failed" ? "Não foi enviado" :
    now?.title ?? (late ? "O Dobby ainda está trabalhando nisso." : `Dobby está criando ${what.intent === "task" ? "a tarefa" : "o evento"}…`))
  const detail = $derived(what.kind === "failed" ? "Ficou guardado em Capturar." : now?.detail)
  const link = $derived(
    what.kind === "sent" ? { name: "Abrir", path: conversationPath(what.channel), hash: "" } :
    made && (now || late) ? { name: now?.stage === "asking" ? "Responder" : "Ver", path: conversationPath(made.channel), hash: `#message-${now?.message ?? made.message}` } : undefined)

  function leave() { capture.dismiss(notice) }

  function opened(event: MouseEvent) {
    // He is already there, and the link would only go to the top.
    if (link!.path === router.path) {
      event.preventDefault()
      if (link!.hash) router.reveal(link!.hash)
    }
    leave()
  }

  let start: number | undefined
  let moved = $state(0)
  function pressed({ clientX, button }: PointerEvent) { if (!button) start = clientX }
  function dragged(event: PointerEvent) {
    if (start === undefined) return
    moved = event.clientX - start
    // Not before it moves, or the taps on what is inside would be lost.
    if (Math.abs(moved) > 5) (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }
  function released({ type }: PointerEvent) {
    if (type === "pointerup" && Math.abs(moved) > SWIPE) leave()
    start = undefined
    moved = 0
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class={[ "toast", moved && "moving" ]} style:translate="{moved}px" style:opacity={1 - Math.min(Math.abs(moved) / 300, 0.7)}
  onpointerdown={pressed} onpointermove={dragged} onpointerup={released} onpointercancel={released}
  onfocusin={() => { focused = true }} onfocusout={() => { focused = false }}>
  {#if what.kind === "sent" || now?.made}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 10 17.5 19 7.5" /></svg>
  {:else if made && !now}<i></i>
  {:else}<svg viewBox="0 0 24 24" aria-hidden="true"><path d={what.kind === "failed" ? "M12 6v7.5M12 17.5h.01" : "M4 5h16v11H10l-4 4v-4H4z"} /></svg>{/if}
  <p><strong>{title}</strong>{#if detail}<small>{detail}</small>{/if}</p>
  {#if link}<a href="{link.path}{link.hash}" draggable="false" onclick={opened}>{link.name}</a>
  {:else if what.kind === "failed"}<button class="again" onclick={() => capture.open()}>Abrir</button>{/if}
  <button class="round" aria-label="Fechar aviso" onclick={leave}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
</div>
