<script lang="ts">
  import type { Snippet } from "svelte"
  import { daysOf } from "../lib/calendar"
  import { dateTime } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import Agenda from "../parts/Agenda.svelte"

  // They go in the header that stays in sight. Above the list, nobody would see them.
  let { links, notices, bottom }: { links: Snippet, notices: Snippet, bottom: Snippet } = $props()

  const google = $derived(lifeboard.copy?.google)
  const days = $derived(daysOf(lifeboard.events, lifeboard.today))
</script>

{#snippet all()}
  {@render notices()}
  {#if google?.failing}
    <p class="notice">A agenda não está atualizando{google.read_at ? `. Dados de ${dateTime(google.read_at)}` : ""}. <a href="/aparelho">Ver por quê</a></p>
  {/if}
{/snippet}

{#if lifeboard.events.length || google?.read_at}
  <Agenda {days} {links} notices={all} {bottom} />
{:else}
  {@render links()}
  {@render notices()}
  <h1>Calendário</h1>
  <p>Seus compromissos aparecem aqui quando você conecta o Google Agenda.</p>
  <p class="actions"><a href="/aparelho">Conectar em Aparelho</a></p>
  {@render bottom()}
{/if}
