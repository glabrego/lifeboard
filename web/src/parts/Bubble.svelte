<script lang="ts">
  import { explain, Refused } from "../lib/api"
  import { clock } from "../lib/conversations"
  import type { Message } from "../lib/db"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import Attachments from "./Attachments.svelte"
  import EntryText from "./EntryText.svelte"

  let { message }: { message: Message } = $props()

  let answering = $state(false)
  let problem = $state("")
  const question = $derived(message.question)

  async function answer(option_id: number) {
    if (!question || answering) return
    answering = true
    problem = ""
    try {
      await lifeboard.change("POST", `/api/v1/questions/${question.id}/answer`, { option_id })
    } catch (error) {
      problem = error instanceof Refused && error.reason === "closed" ? "Esta pergunta já foi encerrada." : explain(error)
      if (error instanceof Refused) lifeboard.refresh()
    } finally {
      answering = false
    }
  }
</script>

<li id="message-{message.id}" class={[ "bubble", message.author ]}>
  <span class="visually-hidden">{message.author === "owner" ? "Você" : "Dobby"}:</span>
  {#if message.attachments.length}<Attachments attachments={message.attachments} offered={message.author === "assistant"} />{/if}
  {#if message.text || !message.attachments.length}
    <div class="text">
      {#if message.author === "owner"}<p class="plain">{message.text}</p>{:else}<EntryText text={message.text} growing={message.state === "writing"} copyable />{/if}
    </div>
  {/if}
  {#if question}
    <div class="choices">
      {#each question.options as option (option.id)}
        {#if question.open}
          <button class={{ main: option.style === "primary" }} disabled={answering || lifeboard.offline} onclick={() => answer(option.id)}>{option.label}</button>
        {:else if option.chosen}
          <p class="chosen">✓ {option.label}</p>
        {/if}
      {/each}
      {#if !question.open && !question.options.some(({ chosen }) => chosen)}<p class="chosen">Encerrada sem resposta</p>{/if}
    </div>
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  {/if}
  {#if message.state !== "writing"}
    <small>{clock(message.sent_at)}{message.state === "waiting" ? ", esperando o Dobby" : ""}</small>
  {/if}
</li>
