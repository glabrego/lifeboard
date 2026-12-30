require "test_helper"

class Vault::NewTaskTest < ActiveSupport::TestCase
  HEAD = "---\ntype: project\n---\n\n# Horta\n\n"

  test "goes below the last task of the section, and nothing else changes" do
    note = "#{HEAD}## Tarefas\n\n- [ ] Regar\n- [x] Podar ✅ 2030-01-09\n  Só os galhos secos.\n\n\n## Notas\n\nTexto  \n"
    assert_equal note.sub("secos.\n", "secos.\n- [ ] Colher\n"), add(note, "Colher")
    assert_equal note.sub("secos.\n", "secos.\n- [ ] Colher ⏫ 📅 2030-01-14\n"), add(note, "Colher", priority: "high", due_on: Date.new(2030, 1, 14))
    assert_equal note.sub("secos.\n", "secos.\n- [ ] Colher 🔼\n"), add(note, "  Colher \n", priority: "medium")
    assert_equal note.sub("secos.\n", "secos.\n- [ ] Pedir ao [[Fulano|ele]] #casa 🔽\n"), add(note, "Pedir ao [[Fulano|ele]] #casa", priority: "low")
    windows = note.gsub("\n", "\r\n")
    assert_equal windows.sub("secos.\r\n", "secos.\r\n- [ ] Colher\r\n"), add(windows, "Colher")
  end

  test "starts a section that is empty or at the end of the note" do
    assert_equal "#{HEAD}## Tarefas\n\n- [ ] Colher\n\n## Notas\n", add("#{HEAD}## Tarefas\n\n## Notas\n", "Colher")
    assert_equal "#{HEAD}## Tarefas\n\n- [ ] Colher\n", add("#{HEAD}## Tarefas\n", "Colher")
    assert_equal "#{HEAD}## Tarefas\n\n- [ ] Colher", add("#{HEAD}## Tarefas", "Colher")
    assert_equal "#{HEAD}## Tarefas\n\n- [ ] Regar\n- [ ] Colher", add("#{HEAD}## Tarefas\n\n- [ ] Regar", "Colher")
    # What he writes when there is nothing to do.
    assert_equal "#{HEAD}## Tarefas\n\n- [ ] Colher\n\n## Notas\n", add("#{HEAD}## Tarefas\n\nNenhuma tarefa aberta.\n\n## Notas\n", "Colher")
  end

  test "isn't mistaken by code or by other headings" do
    note = "#{HEAD}```\n## Tarefas\n```\n\n### Tarefas\n\n- [ ] Outra\n\n## Tarefas\n\n### Horta\n\n- [ ] Regar\n\n# Fim\n"
    assert_equal note.sub("- [ ] Regar\n", "- [ ] Regar\n- [ ] Colher\n"), add(note, "Colher")
    assert_refused(:no_task_section) { add("#{HEAD}```\n## Tarefas\n```\n", "Colher") }
    assert_refused(:no_task_section) { add(HEAD, "Colher") }
  end

  test "refuses one that is already there, which couldn't be completed" do
    note = "#{HEAD}## Tarefas\n\n- [ ] Regar 📅 2030-01-14\n  De manhã.\n- [x] Colher ✅ 2030-01-09\n"
    assert_refused(:already_there) { add(note, "Regar", due_on: Date.new(2030, 1, 14)) }
    assert_includes add(note, "Regar", due_on: Date.new(2030, 1, 15)), "- [ ] Regar 📅 2030-01-15\n"
    assert_includes add(note, "Colher"), "- [ ] Colher\n"
  end

  test "refuses a text that would mean something else in the note" do
    [ "Regar 📅 2030-01-10", "Regar 🔁 every day", "Regar ⏫", "Regar ✅", "Regar ⏳ 2030-01-10" ].each do |text|
      assert_refused(:unsupported_task, text) { add("#{HEAD}## Tarefas\n", text) }
    end
    [ "", " \n ", "a" * 301 ].each { |text| assert_refused(:invalid_task) { add("#{HEAD}## Tarefas\n", text) } }
  end

  private
    def add(note, text, priority: nil, due_on: nil) = Vault::NewTask.new(text:, priority:, due_on:).add_to(note)
    def assert_refused(code, message = nil, &) = assert_equal(code, assert_raises(Vault::Refused, *message, &).code, message)
end
