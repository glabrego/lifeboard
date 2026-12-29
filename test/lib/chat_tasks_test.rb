require "test_helper"
require "rake"

class ChatTasksTest < ActiveSupport::TestCase
  setup do
    Rails.application.load_tasks unless Rake::Task.task_defined?("chat:channel")
    @task = Rake::Task["chat:channel"].tap(&:reenable)
  end

  test "creates a channel or changes its name, and refuses the key of one that was deleted" do
    assert_output("1. Geral (geral)\n") { @task.invoke("geral", "Geral") }
    Channel.add("receitas", "Receitas").remove
    @task.reenable
    _, error = capture_io { assert_raises(SystemExit) { @task.invoke("receitas", "Doces") } }
    assert_match "already used, maybe by a deleted channel", error
    assert_equal [ "Geral" ], Channel.kept.pluck(:name)
  end
end
