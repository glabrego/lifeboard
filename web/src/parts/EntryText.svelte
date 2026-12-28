<script lang="ts">
  import { parseBlocks } from "../lib/markdown"
  import CopyButton from "./CopyButton.svelte"
  import Text from "./Text.svelte"

  let { text, growing = false, copyable = false }: { text: string, growing?: boolean, copyable?: boolean } = $props()
</script>

{#each parseBlocks(text, growing) as block, i (i)}
  {#if "item" in block}<p class="item" data-depth={Math.min(block.depth, 3)}><Text text={block.item} /></p>
  {:else if "quote" in block}<blockquote><Text text={block.quote} /></blockquote>
  {:else if "code" in block && copyable}<div class="copyable"><pre>{block.code}</pre><CopyButton text={block.code} disabled={growing} /></div>
  {:else if "code" in block}<pre>{block.code}</pre>
  {:else}<p><Text text={block.text} /></p>{/if}
{/each}
