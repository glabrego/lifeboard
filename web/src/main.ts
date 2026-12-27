import { mount } from "svelte"
import App from "./App.svelte"
import { lifeboard } from "./lib/lifeboard.svelte"
import { router } from "./lib/router.svelte"
import "./app.css"

router.start()
await lifeboard.start()
mount(App, { target: document.getElementById("app")! })
