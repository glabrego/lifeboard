<script lang="ts">
  let { text, label = "Copiar", disabled = false }: { text: string, label?: string, disabled?: boolean } = $props()

  let copied = $state(false)
  let problem = $state("")
  let timer: ReturnType<typeof setTimeout> | undefined

  // Nothing can be waited for before writeText, or Safari no longer takes it as part of the tap.
  async function copy() {
    clearTimeout(timer)
    copied = false
    problem = ""
    try {
      await navigator.clipboard.writeText(text)
      copied = true
      timer = setTimeout(() => { copied = false }, 2000)
    } catch {
      problem = "Não deu para copiar. Selecione o texto e copie."
    }
  }
</script>

<!-- Without onmousedown the tap would take the focus, and an iPhone would close the keyboard.
     Screen readers follow what changes in a conversation, and with aria-live only the status is read. -->
<button type="button" aria-live="off" {disabled} onclick={copy} onmousedown={(event) => event.preventDefault()}>{copied ? "Copiado" : label}</button>
<span class="visually-hidden" role="status">{copied ? "Copiado" : ""}</span>
{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
