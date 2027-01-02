<script lang="ts">
  import { untrack } from "svelte"
  import { explain, Refused } from "../lib/api"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { notifications, type NotificationSettings } from "../lib/notifications.svelte"

  let settings = $state.raw<NotificationSettings>()
  let problem = $state("")
  let working = $state(false)

  // The settings aren't part of the copy on the device.
  $effect(() => { if (!lifeboard.offline) untrack(() => attempt(load)) })
  // Every time he comes back, maybe from the settings of the system.
  $effect(() => {
    void lifeboard.now
    notifications.check()
  })

  async function load() { settings = await notifications.load() }

  async function attempt(action: () => Promise<unknown>) {
    working = true
    problem = ""
    try {
      await action()
    } catch (error) {
      problem = error instanceof Refused && error.status === 403 ? "Este aparelho não tem permissão para ver ou mudar isto." : explain(error)
    } finally {
      working = false
    }
  }

  async function change(id: number, input: HTMLInputElement) {
    await attempt(async () => {
      await lifeboard.change("PATCH", `/api/v1/channels/${id}`, { notifies: input.checked })
      await load()
    })
    if (problem) input.checked = !input.checked
  }
</script>

<section>
  <h2>Notificações</h2>
  {#if lifeboard.offline}
    <p class="about">Para ver e mudar as notificações, é preciso ter conexão.</p>
  {:else}
    {#if problem}<p class="notice" role="alert">{problem}</p>{/if}

    {#if settings}
      {#if !notifications.supported}
        <p>Para receber notificações no iPhone, adicione o Lifeboard à Tela de Início e abra por lá.</p>
      {:else if notifications.permission === "denied"}
        <p>As notificações estão bloqueadas neste aparelho. No iPhone, mude em Ajustes → Notificações → Lifeboard. No computador, nas configurações do navegador.</p>
      {:else}
        <p role="status">{notifications.on ? "Ligadas neste aparelho." : "Desligadas neste aparelho."}</p>
        <p class="about">O Dobby avisa quando termina de responder, precisa de uma resposta sua ou manda um lembrete.</p>
        <p class="actions">
          {#if notifications.on}
            <button disabled={working} onclick={() => attempt(() => notifications.turnOff())}>Desligar neste aparelho</button>
          {:else}
            <button class="main" disabled={working} onclick={() => attempt(() => notifications.turnOn(settings!.public_key))}>Ligar neste aparelho</button>
          {/if}
        </p>
      {/if}
      {#if settings.channels.length}
        <h3>Canais que avisam</h3>
        <ul>
          {#each settings.channels as { id, name, notifies } (id)}
            <li><label class="choice"><input type="checkbox" role="switch" checked={notifies} disabled={working} onchange={({ currentTarget }) => change(id, currentTarget)}> {name}</label></li>
          {/each}
        </ul>
        <p class="about">Esta escolha vale para todos os seus aparelhos. Respostas ao que você escreveu, perguntas e lembretes sempre avisam.</p>
      {/if}
    {:else if !problem}
      <p role="status">Carregando…</p>
    {/if}
  {/if}
</section>
