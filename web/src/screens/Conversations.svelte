<script lang="ts">
  import { conversationPath, oneLine, unread, when } from "../lib/conversations"
  import { lifeboard } from "../lib/lifeboard.svelte"

  $effect(() => lifeboard.follow())

  const channels = $derived(lifeboard.channels.map((channel) => {
    const messages = lifeboard.messagesByChannel.get(channel.id) ?? []
    const last = messages.reduce<typeof messages[number] | undefined>((a, b) => a && a.id > b.id ? a : b, undefined)
    return { channel, last, unread: unread(channel, messages) }
  }))
</script>

<h1>Conversas</h1>
{#if channels.length}
  <ul class="channels">
    {#each channels as { channel, last, unread } (channel.id)}
      <li>
        <a href={conversationPath(channel.id)}>
          <strong>{channel.name}</strong>
          {#if last}<time datetime={last.sent_at}>{when(last.sent_at, lifeboard.today)}</time>{/if}
          <p>{channel.working ? "Dobby está trabalhando…" : last ? `${last.author === "owner" ? "Você: " : ""}${oneLine(last.text, last.state === "writing")}` : "Nenhuma mensagem ainda"}</p>
          {#if unread}<b><span class="visually-hidden">Não lidas: </span>{unread}</b>{/if}
        </a>
      </li>
    {/each}
  </ul>
{:else}
  <p>Nenhum canal ainda.</p>
{/if}
