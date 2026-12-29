<script lang="ts">
  import { tick } from "svelte"
  import { explain, send } from "../lib/api"
  import type { Channel } from "../lib/db"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import type { NotificationSettings } from "../lib/notifications.svelte"

  let { channel, ask }: { channel: Channel, ask: (what: "rename" | "delete") => void } = $props()

  let shown = $state(false)
  // Everything in it needs the server.
  const open = $derived(shown && !lifeboard.offline)
  let box: HTMLElement
  let trigger: HTMLButtonElement
  let menu: HTMLElement | undefined = $state()

  // It isn't part of the copy on the device, so it is asked for when the menu opens.
  let notifies = $state<boolean>()
  let working = $state(false)
  let problem = $state("")

  const items = () => [ ...menu?.querySelectorAll("button") ?? [] ]

  async function show(keyboard: boolean) {
    shown = true
    problem = ""
    if (channel.kind === "channel") read()
    await tick()
    // With a finger, no item looks chosen.
    if (keyboard) items()[0]?.focus()
    else menu?.focus()
  }

  async function read() {
    try {
      const { channels } = await send<NotificationSettings>("GET", "/api/v1/notifications")
      notifies = channels.find(({ id }) => id === channel.id)?.notifies
    } catch (error) { problem = explain(error) }
  }

  async function mute() {
    if (working || notifies === undefined) return
    working = true
    problem = ""
    try {
      await lifeboard.change("PATCH", `/api/v1/channels/${channel.id}`, { notifies: !notifies })
      notifies = !notifies
    } catch (error) { problem = explain(error) } finally { working = false }
  }

  function choose(event: MouseEvent, what: "rename" | "delete") {
    // The dialog gives the focus back to it. A tap has nothing to give back.
    if (!event.detail) trigger.focus()
    shown = false
    ask(what)
  }

  function pressed(event: KeyboardEvent) {
    if (event.key === "Tab") return void (shown = false)
    if (event.key === "Escape") {
      shown = false
      trigger.focus()
    } else {
      const all = items()
      const at = all.indexOf(document.activeElement as HTMLButtonElement)
      const next = { ArrowDown: (at + 1) % all.length, ArrowUp: Math.max(at, 0) - 1, Home: 0, End: -1 }[event.key]
      if (next === undefined) return
      all.at(next)?.focus()
    }
    event.preventDefault()
  }

  function away({ target }: Event) { if (shown && !box.contains(target as Node)) shown = false }
</script>

<svelte:document onpointerdown={away} />

<div class="options" bind:this={box}>
  <button
    class="round" aria-label="Opções" aria-haspopup="menu" aria-expanded={open} disabled={lifeboard.offline} bind:this={trigger}
    onclick={(event) => { if (open) shown = false; else show(!event.detail) }}
    onkeydown={(event) => { if (event.key === "ArrowDown") { event.preventDefault(); show(true) } }}
  ><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h.01M12 12h.01M18 12h.01" /></svg></button>
  {#if open}
    <div class="menu" role="menu" aria-label="Opções" tabindex="-1" bind:this={menu} onkeydown={pressed}>
      {#if channel.kind === "channel"}
        <button role="menuitem" tabindex="-1" onclick={(event) => choose(event, "rename")}>Renomear e instruções</button>
        <!-- Not disabled, or it would lose the focus. -->
        <button role="menuitem" tabindex="-1" aria-disabled={working || notifies === undefined} onclick={mute}>{notifies === false ? "Ativar notificações" : "Silenciar notificações"}</button>
        {#if !channel.main}<button role="menuitem" tabindex="-1" class="danger" onclick={(event) => choose(event, "delete")}>Apagar canal</button>{/if}
      {:else}
        <button role="menuitem" tabindex="-1" onclick={(event) => choose(event, "rename")}>Renomear</button>
        <button role="menuitem" tabindex="-1" class="danger" onclick={(event) => choose(event, "delete")}>Apagar conversa</button>
      {/if}
      {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
    </div>
  {/if}
</div>
