<script lang="ts">
  import { lifeboard } from "../lib/lifeboard.svelte"

  // One that was made on another device, and opened here from its notification, may
  // not have arrived yet.
  let looked = $state(false)
  lifeboard.refresh().then(() => { looked = true })
</script>

{#if looked}
  <h1>Esta conversa não existe mais.</h1>
  <p>Ir para <a href="/conversas">Conversas</a></p>
{:else}
  <p class="about" role="status">Procurando esta conversa…</p>
{/if}
