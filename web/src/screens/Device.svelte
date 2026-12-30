<script lang="ts">
  import { count } from "../lib/coffee"
  import { dateTime } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import GoogleAgenda from "../parts/GoogleAgenda.svelte"
  import Notifications from "../parts/Notifications.svelte"
  import WritingChoice from "../parts/WritingChoice.svelte"

  const status = $derived.by(() => {
    if (lifeboard.left) return lifeboard.copy ? "Apagando…" : "Nenhum dado guardado, porque você apagou."
    if (!lifeboard.copy) return lifeboard.syncing ? "Baixando seus dados…" : "Nenhum dado guardado ainda."
    if (!lifeboard.copy.complete) return "Cópia incompleta. Ela continua quando houver conexão."
    const { days, tasks, events, coffees, brews, copy } = lifeboard
    const content = [ count(days.length, "dia de log", "dias de log"), count(tasks.length, "tarefa", "tarefas"), count(events.length, "compromisso", "compromissos"), count(coffees.length, "café", "cafés") ].join(", ")
    return `Textos completos: ${content} e ${count(brews.length, "extração", "extrações")}${copy.readAt ? `. Dados de ${dateTime(copy.readAt)}` : ""}.`
  })
  const images = $derived.by(() => {
    if (lifeboard.left || !lifeboard.images) return ""
    const { kept, total } = lifeboard.images
    return kept === total ? `Imagens completas: ${total}.` : `Imagens: ${kept} de ${total}. O resto baixa com o Lifeboard aberto e com conexão.`
  })

  const backup = $derived.by(() => {
    const made = lifeboard.copy?.backup
    if (!made) return "O servidor ainda não guarda uma cópia do banco em outro lugar."
    const last = made.read_at ? `Última cópia do banco: ${dateTime(made.read_at)}.` : "Nenhuma cópia do banco feita ainda."
    return made.failing ? `${last} A tentativa mais recente falhou, e o Lifeboard tenta de novo a cada hora.` : last
  })

  function leave() {
    if (confirm("Apagar os dados deste aparelho? Para ver de novo, vai precisar de conexão.")) lifeboard.leave()
  }
</script>

<h1>Este aparelho</h1>

<section>
  <h2>Cópia dos dados</h2>
  <p role="status">{status}</p>
  {#if images}<p>{images}</p>{/if}
  <p class="about">
    O Lifeboard abre a partir desta cópia, com ou sem internet, e a atualiza enquanto está aberto. Ela é
    protegida só pelo bloqueio de tela do aparelho.
  </p>
  <p class="actions">
    {#if lifeboard.left && !lifeboard.copy}
      <button onclick={() => lifeboard.comeBack()}>Baixar de novo</button>
    {:else if !lifeboard.left && lifeboard.copy}
      <button onclick={leave}>Apagar os dados deste aparelho</button>
    {/if}
  </p>
</section>

{#if !lifeboard.left}<Notifications />{/if}

<WritingChoice />

<GoogleAgenda />

{#if lifeboard.copy && !lifeboard.left}
  <section>
    <h2>Backup</h2>
    <p>{backup}</p>
  </section>
{/if}

<section>
  <h2>No iPhone</h2>
  <p>
    Adicione o Lifeboard à Tela de Início e abra por lá. Em uma aba do Safari, o sistema pode apagar a cópia
    depois de 7 dias sem uso.
  </p>
</section>
