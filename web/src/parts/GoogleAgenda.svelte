<script module lang="ts">
  // How the authorization went, when coming back from Google. Read here because
  // the router keeps only the path of the address.
  let outcome = $state(new URLSearchParams(location.search).get("google"))
</script>

<script lang="ts">
  import { untrack } from "svelte"
  import { Refused, send, type Method } from "../lib/api"
  import { dateTime } from "../lib/dates"
  import { explainGoogle, reason, type GoogleSettings } from "../lib/google"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import CopyButton from "./CopyButton.svelte"

  let settings = $state.raw<GoogleSettings>()
  let problem = $state("")
  let working = $state(false)
  let client = $state({ client_id: "", client_secret: "" })

  // The settings aren't part of the copy on the device.
  $effect(() => { if (!lifeboard.offline) untrack(() => attempt(load)) })
  $effect(() => {
    if (!settings?.reading) return
    const timer = setTimeout(() => attempt(load), 2000)
    return () => clearTimeout(timer)
  })

  async function load() {
    const reading = settings?.reading
    settings = await send<GoogleSettings>("GET", "/api/v1/google")
    if (reading && !settings.reading) await lifeboard.refresh()
  }

  async function attempt(action: () => Promise<unknown>) {
    working = true
    problem = ""
    try {
      await action()
    } catch (error) {
      problem = error instanceof Refused && error.status === 403 ? "Este aparelho não tem permissão para ver ou mudar isto." : explainGoogle(error)
    } finally {
      working = false
    }
  }

  const change = (method: Method, path: string, body?: unknown) => attempt(async () => {
    outcome = null
    await lifeboard.change(method, path, body)
    await load()
  })

  async function saveClient(submit: SubmitEvent) {
    submit.preventDefault()
    await change("PATCH", "/api/v1/google", client)
    if (!problem) client = { client_id: "", client_secret: "" }
  }

  const authorize = () => attempt(async () => {
    const { url } = await send<{ url: string }>("POST", "/api/v1/google/authorize")
    location.assign(url)
  })

  function disconnect() {
    if (confirm("Desconectar o Google Agenda? Os compromissos saem do Lifeboard. O que você escreveu sobre eles fica guardado.")) change("DELETE", "/api/v1/google")
  }
</script>

{#snippet clientForm()}
  <p>No Google Cloud, crie um cliente OAuth do tipo “Aplicativo da Web” e cole nele este URI de redirecionamento:</p>
  <p class="address"><code>{settings?.redirect_uri}</code></p>
  <div class="actions"><CopyButton text={settings!.redirect_uri} label="Copiar endereço" /></div>
  <form class="fields" onsubmit={saveClient}>
    <label>ID do cliente <input type="text" bind:value={client.client_id} required autocomplete="off" autocapitalize="off" spellcheck="false" placeholder={settings?.client_id ? "Já guardado" : undefined}></label>
    <label>Chave secreta do cliente <input type="password" bind:value={client.client_secret} required autocomplete="off" placeholder={settings?.client_secret ? "Já guardada" : undefined}></label>
    <p class="actions"><button disabled={working}>Salvar</button></p>
  </form>
{/snippet}

<section class="google">
  <h2>Google Agenda</h2>
  {#if lifeboard.offline}
    <p class="about">Para ver e mudar estas configurações, é preciso ter conexão.</p>
  {:else}
    {#if outcome && outcome !== "connected"}<p class="notice" role="alert">{reason(outcome)}</p>{/if}
    {#if problem}<p class="notice" role="alert">{problem}</p>{/if}

    {#if settings}
      {#if settings.connected}
        <p role="status">
          {#if settings.reading}Lendo seus compromissos…
          {:else if settings.read_at}Atualizado em {dateTime(settings.read_at)}.{/if}
        </p>
        {#if settings.problem}<p class="notice">{reason(settings.problem)}</p>{/if}
        {#if settings.calendars.length}
          <h3>Agendas para acompanhar</h3>
          <ul>
            {#each settings.calendars as calendar (calendar.id)}
              <li>
                <label class="choice"><input type="checkbox" aria-label="Acompanhar {calendar.name}" checked={calendar.followed} disabled={working} onchange={({ currentTarget }) => change("PATCH", `/api/v1/calendars/${calendar.id}`, { followed: currentTarget.checked })}></label>
                <input type="text" aria-label="Nome da agenda {calendar.name}" value={calendar.name} required onchange={({ currentTarget }) => { if (currentTarget.reportValidity()) change("PATCH", `/api/v1/calendars/${calendar.id}`, { name: currentTarget.value }) }}>
                <small>{calendar.kind === "busy" ? "Mostra só os horários ocupados" : "Mostra os detalhes"}</small>
                {#if calendar.followed}
                  <label class="choice counts"><input type="checkbox" checked={calendar.counts} disabled={working} onchange={({ currentTarget }) => change("PATCH", `/api/v1/calendars/${calendar.id}`, { counts: currentTarget.checked })}> Conta como tempo ocupado<span class="visually-hidden">: {calendar.name}</span></label>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
        <p class="actions">
          <button disabled={working || settings.reading} onclick={() => change("POST", "/api/v1/google/read")}>Atualizar agora</button>
          <button disabled={working} onclick={disconnect}>Desconectar</button>
        </p>
        <details>
          <summary>Cliente e autorização</summary>
          {@render clientForm()}
          <p class="actions"><button disabled={working} onclick={authorize}>Autorizar de novo</button></p>
        </details>
      {:else if settings.client_id && settings.client_secret}
        {#if settings.problem}<p class="notice">{reason(settings.problem)}</p>{/if}
        <p>O cliente está guardado. Falta você autorizar o Lifeboard a ver e editar suas agendas.</p>
        <p class="actions">
          <button class="main" disabled={working} onclick={authorize}>Autorizar no Google</button>
        </p>
        <details>
          <summary>Trocar o cliente</summary>
          {@render clientForm()}
        </details>
      {:else}
        <p>Mostra seus compromissos no calendário.</p>
        {@render clientForm()}
      {/if}
    {:else if !problem}
      <p role="status">Carregando…</p>
    {/if}
  {/if}
</section>
