<script lang="ts">
  import { capture } from "../lib/capture.svelte"
  import CaptureNotice from "./CaptureNotice.svelte"
  import CaptureSheet from "./CaptureSheet.svelte"
</script>

{#if capture.shown}<CaptureSheet />{/if}
<!-- Always here, or screen readers wouldn't say what comes into it. -->
<div class={{ toasts: true, showing: capture.notices.length }} role="status" aria-atomic="false">
  {#each capture.notices as notice (notice.key)}<CaptureNotice {notice} />{/each}
</div>
