<script lang="ts">
  import type { Attachment } from "../lib/db"
  import { originalUrl, size } from "../lib/files"
  import { Saving, shares } from "../lib/saving.svelte"

  let { file }: { file: Attachment } = $props()

  const saving = new Saving()

  function opened(event: MouseEvent) {
    if (!shares([ file ])) return
    event.preventDefault()
    saving.save([ file ])
  }
</script>

{#snippet content()}
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6zM14 3v4h4" /></svg>
  <strong>{file.name}</strong>
{/snippet}

{#if file.original}
  <a class="file" href={originalUrl(file)} target="_blank" onclick={opened}>
    {@render content()}
    <small>{saving.state === "getting" ? "Baixando…" : saving.state === "ready" ? "Pronto. Toque para salvar" : size(file.bytes)}</small>
  </a>
  {#if saving.problem}<p class="problem" role="alert">{saving.problem}</p>{/if}
{:else}
  <div class="file">{@render content()}<small>O original foi apagado depois de 30 dias.</small></div>
{/if}
