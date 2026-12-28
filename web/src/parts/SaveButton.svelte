<script lang="ts">
  import type { Attachment } from "../lib/db"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { Saving } from "../lib/saving.svelte"

  let { attachments, label }: { attachments: Attachment[], label: string } = $props()

  const saving = new Saving()
</script>

<button class="save" disabled={lifeboard.offline || saving.state === "getting"} onclick={() => saving.save(attachments)}>
  {saving.state === "getting" ? "Baixando…" : saving.state === "ready" ? "Pronto. Toque para salvar" : label}
</button>
{#if saving.problem}<p class="problem" role="alert">{saving.problem}</p>{/if}
