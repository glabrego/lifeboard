import { SvelteMap, SvelteSet } from "svelte/reactivity"
import { explain, Refused } from "./api"
import { lifeboard } from "./lifeboard.svelte"
import { nameOf, type ProjectTask } from "./tasks"

const REASONS: Record<string, string> = {
  changed_in_vault: "Esta tarefa mudou no Obsidian, e nada foi alterado. Confira como ela está agora.",
  not_found: "Esta tarefa mudou no Obsidian, e nada foi alterado. Confira como ela está agora.",
  next_changed: "A próxima vez desta rotina já mudou na nota. Para desfazer, use o Obsidian.",
  only_today: "Só dá para desfazer no dia em que a tarefa foi concluída.",
  unsupported_recurrence: "O Lifeboard não sabe calcular a próxima data desta rotina. Use o Obsidian.",
  unsupported_task: "Esta tarefa tem marcações que o Lifeboard não conhece. Use o Obsidian.",
  already_there: "Já existe uma tarefa igual a esta, aberta, neste projeto.",
  no_task_section: "A nota deste projeto não tem a seção Tarefas. Crie a seção no Obsidian primeiro.",
  invalid_task: "Escreva a tarefa em até 300 caracteres.",
  invalid_date: "Escolha hoje ou um dia depois.",
  vault_unavailable: "O Lifeboard não conseguiu mexer na nota, e nada foi alterado. Tente de novo daqui a pouco."
}

export const reason = (error: unknown) => (error instanceof Refused && REASONS[error.reason]) || explain(error)

// Completing tasks and undoing it. The list a task is in can change meanwhile,
// so what is going on with each one is kept here.
class Completion {
  saving = new SvelteSet<number>()
  problems = new SvelteMap<number, { name: string, message: string }>()
  // What just happened, for screen readers.
  news = $state("")

  async toggle(task: ProjectTask): Promise<void> {
    if (this.saving.has(task.id) || lifeboard.offline) return

    const name = nameOf(task)
    this.saving.add(task.id)
    this.problems.delete(task.id)
    this.news = ""
    try {
      await lifeboard.change(task.status === "done" ? "DELETE" : "POST", `/api/v1/tasks/${task.id}/completion`)
      await this.#shown(task)
      this.news = `${task.status === "done" ? "Reaberta" : "Concluída"}: ${name}`
    } catch (error) {
      this.problems.set(task.id, { name, message: reason(error) })
      // The server has just read the note again.
      if (error instanceof Refused) lifeboard.refresh()
    } finally {
      this.saving.delete(task.id)
    }
  }

  // The copy on the device is ready a moment before the screen, and the button
  // would look as if nothing had happened.
  async #shown({ id, status }: ProjectTask) {
    for (let tries = 0; tries < 40 && lifeboard.tasks.some((task) => task.id === id && task.status === status); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
  }
}

export const completion = new Completion()
