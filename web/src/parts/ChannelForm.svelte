<script lang="ts">
  import { untrack } from "svelte"
  import { explain, Refused } from "../lib/api"
  import { arrived } from "../lib/channels"
  import { conversationPath } from "../lib/conversations"
  import type { Channel } from "../lib/db"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { router } from "../lib/router.svelte"
  import Dialog from "./Dialog.svelte"

  // Without a channel, it creates one.
  let { channel, close }: { channel?: Channel, close: () => void } = $props()

  // As it was when the form opened, even if an update arrives in the meantime.
  const opened = untrack(() => channel)
  const temporary = opened?.kind === "temporary"
  const title = !opened ? "Novo canal" : temporary ? "Renomear conversa" : "Renomear e instruções"
  // The same one in every try, so that the channel is never created twice.
  const key = crypto.randomUUID()

  let name = $state(opened?.name ?? "")
  let instructions = $state(opened?.instructions ?? "")
  let sending = $state(false)
  let problem = $state("")

  async function save(event: SubmitEvent) {
    event.preventDefault()
    sending = true
    problem = ""
    const written = { name: name.trim(), ...(temporary ? {} : { instructions: instructions.trim() || null }) }
    try {
      if (opened) {
        await lifeboard.change("PATCH", `/api/v1/channels/${opened.id}`, written)
        close()
      } else {
        const { id } = await lifeboard.change<{ id: number }>("POST", "/api/v1/channels", { kind: "channel", key, ...written })
        await arrived(id)
        close()
        router.go(conversationPath(id))
      }
    } catch (error) {
      problem = error instanceof Refused && error.reason === "invalid" ? "O nome pode ter até 60 caracteres, e as instruções até 4.000." : explain(error)
    } finally {
      sending = false
    }
  }
</script>

<Dialog {title} locked={sending} {close}>
  <form onsubmit={save} aria-busy={sending}>
    <div class="fields">
      <label>Nome <input type="text" bind:value={name} maxlength="60" autocomplete="off"></label>
      {#if !temporary}<label>Instruções para o Dobby (opcional) <textarea rows="4" bind:value={instructions} maxlength="4000"></textarea></label>{/if}
    </div>
    {#if problem}<p class="problem" role="alert">{problem}</p>
    {:else if lifeboard.offline}<p>É preciso ter conexão.</p>{/if}
    <p class="actions">
      <button type="button" disabled={sending} onclick={close}>Cancelar</button>
      <button class="main" disabled={sending || lifeboard.offline || !name.trim()}>{opened ? "Salvar" : "Criar canal"}</button>
    </p>
  </form>
</Dialog>
