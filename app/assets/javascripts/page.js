// Things that depend on the device's own clock or on what is already on the
// page, so they work the same with and without the server.
const today = document.querySelector("[data-today]")
if (today) {
  const text = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })
  today.textContent = text.charAt(0).toUpperCase() + text.slice(1)
}

for (const section of document.querySelectorAll("[data-filterable]")) {
  const buttons = [ ...section.querySelectorAll("[data-filter]") ]
  const items = [ ...section.querySelectorAll("[data-method]") ]
  const chosen = { method: "", days: "" }

  const apply = () => {
    const first = new Date()
    first.setDate(first.getDate() - (Number(chosen.days) - 1))
    // Swedish dates are written as YYYY-MM-DD.
    const since = chosen.days ? first.toLocaleDateString("sv-SE") : ""

    let count = 0
    for (const item of items) {
      const shown = (!chosen.method || item.dataset.method === chosen.method) && item.dataset.date >= since
      item.hidden = !shown
      if (shown) count += 1
    }
    section.querySelector("[data-count]").textContent = count
    section.querySelector("[data-none]")?.toggleAttribute("hidden", count > 0)
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      chosen[button.dataset.filter] = button.value
      for (const other of buttons.filter((other) => other.dataset.filter === button.dataset.filter)) {
        other.setAttribute("aria-pressed", other === button)
      }
      apply()
    })
  }
}
