<script lang="ts">
  import { writing } from "../lib/writing.svelte"
</script>

<section>
  <h2>Escrever mensagens</h2>
  <label class="switch">Enviar com Enter <input type="checkbox" role="switch" checked={writing.enterSends} onchange={({ currentTarget }) => writing.sendWithEnter(currentTarget.checked)}></label>
  <p class="about">
    {writing.enterSends ? "Enter envia, e Shift + Enter pula a linha." : "Enter pula a linha, e ⌘ + Enter envia."} Vale para as conversas e para o Capturar.
  </p>
</section>
