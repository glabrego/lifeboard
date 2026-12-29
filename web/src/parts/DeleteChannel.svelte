<script lang="ts">
  import { onDestroy, untrack } from "svelte"
  import { explain } from "../lib/api"
  import { dropDraft, replace } from "../lib/channels"
  import { conversationPath, losses } from "../lib/conversations"
  import type { Channel } from "../lib/db"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { router } from "../lib/router.svelte"
  import Dialog from "./Dialog.svelte"

  let { channel, close }: { channel: Channel, close: () => void } = $props()

  const { id, name, kind } = untrack(() => channel)
  const temporary = kind === "temporary"
  const main = $derived(lifeboard.channels.find(({ main }) => main)?.name)
  let sending = $state(false)
  let problem = $state("")

  function leave() { if (router.path === conversationPath(id)) replace("/conversas") }
  // The news that it is gone can come before the answer, and take this screen away.
  onDestroy(() => { if (sending) leave() })

  async function remove() {
    sending = true
    problem = ""
    try {
      await lifeboard.change("DELETE", `/api/v1/channels/${id}`)
      dropDraft(id)
      leave()
    } catch (error) {
      problem = explain(error)
    } finally {
      sending = false
    }
  }
</script>

<Dialog title={temporary ? `Apagar a conversa ${name}?` : `Apagar o canal ${name}?`} locked={sending} {close}>
  {#if temporary}
    <p>Ela some daqui e do histórico do Dobby. Não dá para desfazer.</p>
  {:else}
    <p>{losses(lifeboard.messagesByChannel.get(id) ?? [])}</p>
    <p>O que uma automação mandar para ele passa a chegar em {main}.</p>
  {/if}
  {#if problem}<p class="problem" role="alert">{problem}</p>
  {:else if lifeboard.offline}<p>É preciso ter conexão.</p>{/if}
  <p class="actions">
    <button disabled={sending} onclick={close}>Cancelar</button>
    <button class="danger" disabled={sending || lifeboard.offline} onclick={remove}>{temporary ? "Apagar conversa" : "Apagar canal"}</button>
  </p>
</Dialog>
