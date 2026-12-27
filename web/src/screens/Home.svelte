<script lang="ts">
  import { lifeboard } from "../lib/lifeboard.svelte"
  import CoffeeDays from "../parts/CoffeeDays.svelte"
  import Consumption from "../parts/Consumption.svelte"
  import CurrentBook from "../parts/CurrentBook.svelte"
  import DayLog from "../parts/DayLog.svelte"
  import Movement from "../parts/Movement.svelte"
</script>

<DayLog date={lifeboard.today} />
<Movement />
<CoffeeDays />
<Consumption />
<CurrentBook />
