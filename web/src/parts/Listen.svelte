<script lang="ts">
  import { Refused } from "../lib/api"
  import type { Message } from "../lib/db"
  import { voiceOf } from "../lib/files"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { canBeSpoken } from "../lib/voices"

  // Next to the time of an answer. When the voice arrives it is among the attachments,
  // and waits for another tap: an iPhone wouldn't let it play by itself.
  let { message }: { message: Message } = $props()

  let asking = $state(false)
  let failure: "" | "offline" | "refused" | "failed" = $state("")
  const speech = $derived(message.speech)
  const busy = $derived(asking || speech === "asked" || speech === "making")
  const failed = $derived(failure || speech === "failed")
  const offered = $derived(busy || speech === "failed" || (!voiceOf(message)?.original && canBeSpoken(message)))

  // From any news on, the data says it. It can fail before the request is over.
  $effect(() => {
    void speech
    asking = false
    failure = ""
  })

  async function ask() {
    asking = true
    failure = ""
    try {
      await lifeboard.change("POST", `/api/v1/messages/${message.id}/speech`)
    } catch (error) {
      failure = !(error instanceof Refused) ? "offline" : error.status === 422 ? "refused" : "failed"
    } finally {
      asking = false
    }
  }
</script>

{#snippet button(label: string)}<button class="listen" disabled={lifeboard.offline} onclick={ask}>{label}</button>{/snippet}

{#if offered}
  {" · "}{#if busy}Preparando o áudio…
  {:else if failure === "refused"}Esta mensagem não pode virar áudio.
  {:else if failed}{failure === "offline" ? "Sem conexão com o Lifeboard." : "Não deu para gerar o áudio."} {@render button("Tentar de novo")}
  {:else}{@render button("Ouvir")}{/if}
{/if}
