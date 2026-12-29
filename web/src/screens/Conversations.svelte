<script lang="ts">
  import { conversationPath, inGroups, leaving, said, when, type Listed } from "../lib/conversations"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { router } from "../lib/router.svelte"
  import ChannelForm from "../parts/ChannelForm.svelte"
  import Working from "../parts/Working.svelte"

  $effect(() => lifeboard.follow())

  let creating = $state(false)
  const groups = $derived(inGroups(lifeboard.channels, lifeboard.messagesByChannel))

  function about({ channel, last }: Listed): string {
    if (!last) return "Nenhuma mensagem ainda"
    return channel.kind === "temporary" ? leaving(last.sent_at, lifeboard.now) : `${last.author === "owner" ? "Você: " : ""}${said(last)}`
  }
</script>

{#snippet rows(list: Listed[], temporary = false)}
  <ul class={{ channels: true, temporary }}>
    {#each list as listed (listed.channel.id)}
      {const { channel, last, unread } = $derived(listed)}
      {const path = $derived(conversationPath(channel.id))}
      <li>
        <a href={path} aria-current={router.path === path ? "page" : undefined}>
          <strong>{channel.name}</strong>
          {#if last}<time datetime={last.sent_at}>{when(last.sent_at, lifeboard.today)}</time>{/if}
          <p>{#if channel.working}<Working channel={channel.id} />{:else}{about(listed)}{/if}</p>
          {#if unread}<b><span class="visually-hidden">Não lidas: </span>{unread}</b>{/if}
        </a>
      </li>
    {/each}
  </ul>
{/snippet}

<h1>Conversas</h1>

<div class="group"><h2>Canais</h2><button disabled={lifeboard.offline} onclick={() => { creating = true }}>Novo canal</button></div>
{#if groups.lasting.length}{@render rows(groups.lasting)}{:else}<p>Nenhum canal ainda.</p>{/if}

<div class="group"><h2>Temporárias</h2><button disabled={lifeboard.offline} onclick={() => router.go("/conversas/nova")}>Nova conversa</button></div>
<p class="about">Somem depois de 7 dias sem uso.</p>
{@render rows(groups.temporaries, true)}

{#if creating}<ChannelForm close={() => { creating = false }} />{/if}
