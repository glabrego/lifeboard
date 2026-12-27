<script lang="ts">
  import { lifeboard } from "../lib/lifeboard.svelte"
  import CoffeeDays from "../parts/CoffeeDays.svelte"
  import DayLog from "../parts/DayLog.svelte"
</script>

<DayLog date={lifeboard.today} />
<CoffeeDays />
