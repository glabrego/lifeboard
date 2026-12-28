<script lang="ts">
  import { explain, Refused } from "../lib/api"
  import { clock } from "../lib/conversations"
  import type { Attachment, Message } from "../lib/db"
  import { voiceOf } from "../lib/files"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { suggestionsOf } from "../lib/suggestions"
  import Attachments from "./Attachments.svelte"
  import EntryText from "./EntryText.svelte"
  import Listen from "./Listen.svelte"
  import Suggestion from "./Suggestion.svelte"
  import Voice from "./Voice.svelte"

  let { message }: { message: Message } = $props()

  let answering = $state(false)
  let problem = $state("")
  const suggestions = $derived(suggestionsOf(message))
  const voice = $derived(voiceOf(message))
  const files = $derived(message.attachments.filter((file) => file !== voice))
  const question = $derived(message.questions.find(({ text }) => text === null))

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

<!-- One that is made again starts from its beginning. -->
{#snippet player(file: Attachment)}{#key file.id}<Voice {file} />{/key}{/snippet}

<li id="message-{message.id}" class={[ "bubble", message.author ]}>
  <span class="visually-hidden">{message.author === "owner" ? "Você" : "Dobby"}:</span>
  {#if files.length}<Attachments attachments={files} offered={message.author === "assistant"} />{/if}
  {#if message.text || !(message.attachments.length || suggestions.length)}
    <div class="text">
      {#if message.author === "owner"}<p class="plain">{message.text}</p>{:else}<EntryText text={message.text} growing={message.state === "writing"} copyable />{/if}
    </div>
  {/if}
  {#if voice && message.author === "owner"}
    <div class="text">
      {@render player(voice)}
      {#if voice.transcript}<p class="plain">{voice.transcript}</p>
      {:else}<p class="unheard">{voice.transcript === null ? "Transcrevendo…" : "Não deu para entender o áudio."}</p>{/if}
    </div>
  {:else if voice}{@render player(voice)}{/if}
  {#if suggestions.length}
    <ul class="offers" aria-label="Sugestões">{#each suggestions as suggestion (suggestion.id)}<Suggestion {suggestion} />{/each}</ul>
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
    <small>{clock(message.sent_at)}{message.state === "waiting" ? ", esperando o Dobby" : ""}<Listen {message} /></small>
  {/if}
</li>
