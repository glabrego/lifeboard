require "test_helper"

class ProjectTest < ActiveSupport::TestCase
  test "a task keeps its identity when it is done, postponed or moved" do
    in_house do |write|
      routine = Task.find_by!(status: "open", recurrence: "every week on Monday, Friday when done")
      call = Task.find_by!(priority: "high")

      # As the plugin does: the next one goes above the one that was done.
      write.call("- [ ] Descer o lixo ♻️ #casa 🔁 every week on Monday, Friday when done 📅 2030-01-11",
        "- [ ] Descer o lixo ♻️ #casa 🔁 every week on Monday, Friday when done 📅 2030-01-14\n" \
        "- [x] Descer o lixo ♻️ #casa 🔁 every week on Monday, Friday when done 📅 2030-01-11 ✅ 2030-01-11")
      write.call("⏫ 📅 2030-01-09", "⏫ 📅 2030-01-12")

      assert_equal [ "done", Date.new(2030, 1, 11) ], routine.reload.then { |task| [ task.status, task.done_on ] }
      assert_equal Date.new(2030, 1, 12), call.reload.due_on
      assert_equal 5, call.position
    end
  end

  test "sends only the tasks that changed" do
    in_house do |write|
      last_change = Change.maximum(:id)
      write.call("⏫ 📅 2030-01-09", "📅 2030-01-09")

      assert_equal [ [ "Task", Task.find_by!(due_on: "2030-01-09").id ] ], Change.where(id: (last_change + 1)..).pluck(:record_type, :record_id)
    end
  end

  test "knows which tasks are of work, by the area" do
    read_vault
    assert_equal({ "Casa" => false, "Site novo" => true, "Trabalho" => true }, Project.order(:name).to_h { |project| [ project.name, project.to_device[:work] ] })
  end

  test "a project outlives its area, and finds it again" do
    with_vault do |vault|
      read_vault(vault)
      project = Project.find_by!(name: "Site novo")
      note = vault.join("References/Trabalho.md")
      text = note.read

      note.delete
      read_vault(vault)
      assert_nil project.reload.area

      note.write(text)
      read_vault(vault)
      assert_equal "Trabalho", project.reload.area.name
    end
  end

  private
    def in_house
      with_vault do |vault|
        read_vault(vault)
        note = vault.join("References/Casa.md")
        yield ->(from, to) { note.write(note.read.sub(from) { to }); read_vault(vault) }
      end
    end
end
