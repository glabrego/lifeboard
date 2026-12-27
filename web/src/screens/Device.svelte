<script lang="ts">
  import { count } from "../lib/coffee"
  import { dateTime } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"

  const status = $derived.by(() => {
    if (lifeboard.left) return lifeboard.copy ? "Apagando…" : "Nenhum dado guardado, porque você apagou."
    if (!lifeboard.copy) return lifeboard.syncing ? "Baixando seus dados…" : "Nenhum dado guardado ainda."
    if (!lifeboard.copy.complete) return "Cópia incompleta. Ela continua quando houver conexão."
    const { coffees, brews, copy } = lifeboard
    const content = `${count(coffees.length, "café", "cafés")} e ${count(brews.length, "extração", "extrações")}`
    return `Completa, com ${content}${copy.readAt ? `. Dados de ${dateTime(copy.readAt)}` : ""}.`
  })

  function leave() {
    if (confirm("Apagar os dados deste aparelho? Para ver de novo, vai precisar de conexão.")) lifeboard.leave()
  }
</script>

<h1>Este aparelho</h1>

<section>
  <h2>Cópia dos dados</h2>
  <p role="status">{status}</p>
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

<section>
  <h2>No iPhone</h2>
  <p>
    Adicione o Lifeboard à Tela de Início e abra por lá. Em uma aba do Safari, o sistema pode apagar a cópia
    depois de 7 dias sem uso.
  </p>
</section>
