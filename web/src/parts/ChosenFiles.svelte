<script lang="ts">
  import { SvelteSet } from "svelte/reactivity"
  import { count } from "../lib/coffee"
  import { size } from "../lib/files"
  import { imageUrl } from "../lib/images"
  import type { Upload, Uploads } from "../lib/uploads.svelte"

  // While the message is being sent, nothing can be taken from it.
  let { files, locked }: { files: Uploads, locked: boolean } = $props()

  const going = $derived(files.list.filter(({ state }) => state === "waiting" || state === "going"))
  const failed = $derived(files.list.filter(({ state }) => state === "failed"))
  const failures = $derived([ ...Map.groupBy(failed, ({ problem }) => problem) ])

  // Not every browser draws every kind of photo. The small copy comes after it is sent.
  const broken = new SvelteSet<string>()
  const picture = ({ preview, attachment }: Upload) =>
    [ preview, attachment?.digest && imageUrl(attachment.digest) ].find((address) => address && !broken.has(address))

  let row: HTMLElement
  let total = 0
  $effect(() => {
    if (files.list.length > total) row.scrollLeft = row.scrollWidth
    total = files.list.length
  })
</script>

<ul class="chosen-files" aria-label="Arquivos da mensagem" bind:this={row}>
  {#each files.list as upload (upload.key)}
    {const image = $derived(picture(upload))}
    <li class={{ named: !image, coming: upload.state !== "there" }}>
      {#if image}<img src={image} alt={upload.name} onerror={() => broken.add(image)}>
      {:else}<strong>{upload.name}</strong><small>{size(upload.bytes)}</small>{/if}
      {#if upload.state === "failed"}<b aria-hidden="true">!</b>
      {:else if upload.state !== "there"}<progress value={upload.part} aria-label="Enviando {upload.name}"></progress>{/if}
      <button type="button" aria-label="Tirar {upload.name}" disabled={locked} onclick={() => files.remove(upload)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg></button>
    </li>
  {/each}
</ul>
{#if failed.length}
  <div class="failures" role="alert">
    {#each failures as [ problem, uploads ] (problem)}
      <p class="problem">{uploads.length > 1 ? count(uploads.length, "", "arquivos não foram") : `${uploads[0]!.name} não foi`}: {problem}.</p>
    {/each}
    {#if failed.some(({ file }) => file)}<button type="button" onclick={() => files.retry()}>Tentar de novo</button>{/if}
  </div>
{:else if going.length}
  <p class="about" role="status">Enviando os arquivos, {going.length > 1 ? "faltam" : "falta"} {going.length}. Depois você pode mandar a mensagem.</p>
{/if}
