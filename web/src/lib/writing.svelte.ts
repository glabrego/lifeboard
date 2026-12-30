const ENTER = "lifeboard-enter-sends"

// How he likes to send what he writes on this device.
class Writing {
  enterSends = $state(localStorage.getItem(ENTER) !== null)

  sendWithEnter(on: boolean) {
    this.enterSends = on
    if (on) localStorage.setItem(ENTER, "")
    else localStorage.removeItem(ENTER)
  }

  // With Command it always sends, and Control is for keyboards without it.
  sends(event: KeyboardEvent): boolean {
    // Safari says that the Enter that ends a composition is out of it, but keeps this code.
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return false
    return event.metaKey || event.ctrlKey || this.enterSends
  }
}

export const writing = new Writing()
