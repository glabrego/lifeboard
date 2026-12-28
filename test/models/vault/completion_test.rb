require "test_helper"

class Vault::CompletionTest < ActiveSupport::TestCase
  # Each thread has its own connection, so they need to see the same data.
  self.use_transactional_tests = false

  teardown do
    [ Task, Project, Day, Coffee, Note, Image, Change, Source, Setting ].each(&:destroy_all)
  end

  test "changes made at the same time are all kept, also while the vault is read" do
    with_vault do |vault|
      note = vault.join("References/Horta.md")
      names = ("a".."h").map { |letter| "Tarefa #{letter}" }
      note.write("---\ntype: area\n---\n\n#{names.map { |name| "- [ ] #{name} 🔁 every day 📅 2030-01-10\n" }.join}")
      before = note.read
      read_vault(vault)
      tasks = names.map { |name| Task.find_by!(text: name) }

      at_once(tasks, vault) { |task| Vault::Completion.new(task, vault:).create }
      assert_equal 8, note.read.scan(/^- \[x\]/).size
      assert_equal 8, note.read.scan(/^- \[ \]/).size
      assert_equal [ "done" ], tasks.map { |task| task.reload.status }.uniq

      at_once(tasks, vault) { |task| Vault::Completion.new(task, vault:).destroy }
      assert_equal before, note.read
      assert_equal 8, Project.find_by!(name: "Horta").tasks.count
    end
  end

  test "waits for whoever is using the vault, but not forever" do
    with_vault do |vault|
      Vault::Lock.hold(vault) do
        assert_raises(Vault::Reader::Unavailable) { Vault::Lock.hold(vault, wait: 0.1) { flunk } }
      end
      assert_equal :done, Vault::Lock.hold(vault, wait: 0) { :done }
    end
  end

  private
    def at_once(tasks, vault)
      threads = tasks.map { |task| Thread.new { Rails.application.executor.wrap { yield task } } }
      threads << Thread.new { Rails.application.executor.wrap { 5.times { Vault::Reader.new(vault).read } } }
      threads.each(&:join)
    end
end
