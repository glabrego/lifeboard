require "test_helper"

class Vault::TaskListTest < ActiveSupport::TestCase
  test "reads tasks with their signs" do
    list = fixture("Casa")

    assert_equal [ "area", nil, false ], [ list.kind, list.area_name, list.archived? ]
    assert_equal %w[ open done cancelled open ], list.tasks.pluck(:status)
    assert_equal({
      text: "Descer o lixo ♻️ #casa", description: nil, status: "done", priority: nil,
      recurrence: "every week on Monday, Friday when done", due_on: Date.new(2030, 1, 7), done_on: Date.new(2030, 1, 8)
    }, list.tasks.second)
    assert_equal({
      text: "Ligar pro [[Fulano de Tal|Fulano]] sobre a [porta](https://example.com/porta)",
      description: "Ele atende de manhã.\n- Levar a medida", status: "open", priority: "high",
      recurrence: nil, due_on: Date.new(2030, 1, 9), done_on: nil
    }, list.tasks.fourth)
  end

  test "reads the area of a project, and only notes of areas and projects" do
    assert_equal [ "project", "Trabalho" ], fixture("Site novo").then { |list| [ list.kind, list.area_name ] }
    assert Vault::TaskList.new("---\ntype: project\narchived: true\n---\n").archived?

    person = fixture("Fulano de Tal")
    assert_not person.found?
    assert_empty person.tasks
  end

  test "keeps what only looks like a sign" do
    assert_equal "Festa 🎉 2030-01-10 e every day", task("Festa 🎉 2030-01-10 e every day 📅 2030-01-10")[:text]
    assert_nil task("Data errada 📅 2030-13-40")[:due_on]
    assert_equal "every month on the 1st", task("Trocar o refil (11h) 🔁 every month on the 1st 📅 2030-02-01")[:recurrence]
  end

  private
    def fixture(name) = Vault::TaskList.new(Rails.root.join("test/fixtures/vault/References/#{name}.md").read)
    def task(line) = Vault::TaskList.new("---\ntype: area\n---\n- [ ] #{line}\n").tasks.sole
end
