require "test_helper"

class CompletionsTest < ActionDispatch::IntegrationTest
  TODAY = Date.new(2030, 1, 10)
  NOTE = <<~MARKDOWN
    ---
    type: area
    updated-at: 2030-01-01 08:00
    ---

    - [ ] Podar a roseira 📅 2030-01-09
      Só os galhos secos.
    - [ ] Regar 🔁 every day when done 📅 2030-01-11
    - [ ] Adubar 🔁 every weekday 📅 2030-01-10
    - [x] Plantar 📅 2030-01-08 ✅ 2030-01-09
  MARKDOWN

  setup do
    travel_to Time.zone.local(2030, 1, 10, 12)
    @vault = Pathname(Dir.mktmpdir)
    FileUtils.cp_r(Rails.root.join("test/fixtures/vault/."), @vault)
    @note = @vault.join("References/Horta.md")
    @note.write(NOTE)
    @path = Rails.configuration.x.vault_path
    Rails.configuration.x.vault_path = @vault
    read_vault(@vault)
  end

  teardown do
    Rails.configuration.x.vault_path = @path
    @vault.rmtree
  end

  test "completes and reopens a task" do
    task = find("Podar a roseira")
    first = Change.maximum(:id)

    assert_equal 204, complete(task)
    assert_equal NOTE.sub("- [ ] Podar a roseira 📅 2030-01-09", "- [x] Podar a roseira 📅 2030-01-09 ✅ 2030-01-10"), @note.read
    assert_equal [ "done", TODAY ], state(task)
    assert_equal [ [ "Task", task.id ] ], Change.where(id: (first + 1)..).pluck(:record_type, :record_id)

    assert_equal 204, reopen(task)
    assert_equal NOTE, @note.read
    assert_equal [ "open", nil ], state(task)
  end

  test "a routine done early keeps its identity, and a second tap doesn't complete the next one" do
    routine = find("Regar")

    assert_equal 204, complete(routine)
    after = @note.read
    # Due on the same date, because it counts from today.
    assert_includes after, "- [ ] Regar 🔁 every day when done 📅 2030-01-11\n- [x] Regar 🔁 every day when done 📅 2030-01-11 ✅ 2030-01-10\n"
    assert_equal [ "done", TODAY ], state(routine)
    assert_equal 1, Task.where(text: "Regar", status: "open").count

    assert_equal 204, complete(routine)
    assert_equal after, @note.read

    # Reading the vault afterwards agrees.
    assert_empty read_vault(@vault)
    assert_equal [ "done", TODAY ], state(routine)

    assert_equal 204, reopen(routine)
    assert_equal NOTE, @note.read
    assert_equal 1, Task.where(text: "Regar").count
  end

  test "writes nothing when the task changed, and shows what is there" do
    task = find("Podar a roseira")
    changed = NOTE.sub("Podar a roseira 📅 2030-01-09", "Podar a roseira 📅 2030-01-15")
    @note.write(changed)

    assert_refused 409, "changed_in_vault", complete(task)
    assert_equal changed, @note.read
    assert_equal Date.new(2030, 1, 15), task.reload.due_on

    # Now it is known as it is.
    assert_equal 204, complete(task)
    assert_equal changed.sub("- [ ] Podar a roseira 📅 2030-01-15", "- [x] Podar a roseira 📅 2030-01-15 ✅ 2030-01-10"), @note.read
  end

  test "a change elsewhere in the note stays" do
    task = find("Podar a roseira")
    @note.write("#{NOTE}\nEscrito agora\n")

    assert_equal 204, complete(task)
    assert @note.read.end_with?("\nEscrito agora\n")
  end

  test "doesn't undo a routine when the next one changed" do
    routine = find("Regar")
    complete(routine)
    changed = @note.read.sub("- [ ] Regar", "- [ ] Regar bem")
    @note.write(changed)

    assert_refused 409, "next_changed", reopen(routine)
    assert_equal changed, @note.read
  end

  test "undoes only what was done today" do
    assert_refused 422, "only_today", reopen(find("Plantar"))

    task = find("Podar a roseira")
    complete(task)
    travel 1.day
    assert_refused 422, "only_today", reopen(task)
  end

  test "refuses a rule it doesn't know" do
    assert_refused 422, "unsupported_recurrence", complete(find("Adubar"))
    assert_equal NOTE, @note.read
  end

  test "a note that is gone or can't be written" do
    task = find("Podar a roseira")
    @note.chmod(0o444)
    assert_refused 500, "vault_unavailable", complete(task)
    @note.delete
    assert_refused 409, "changed_in_vault", complete(task)
    assert_not @note.exist?
    @vault.rename("#{@vault}-away")
    assert_refused 500, "vault_unavailable", complete(task)
    Pathname("#{@vault}-away").rename(@vault)

    assert_equal 404, post("/api/v1/tasks/0/completion", headers: OWNER)
  end

  test "only the owner can" do
    task = find("Podar a roseira")
    [ {}, OWNER.except("X-Lifeboard"), OWNER.merge("Tailscale-User-Login" => "outra@example.com") ].each do |headers|
      assert_refused 403, "forbidden", post(api_v1_task_completion_path(task), headers:)
      assert_refused 403, "forbidden", delete(api_v1_task_completion_path(task), headers:)
    end
    assert_equal NOTE, @note.read
  end

  private
    def find(text) = Task.find_by!(text:)
    def complete(task) = post(api_v1_task_completion_path(task), headers: OWNER)
    def reopen(task) = delete(api_v1_task_completion_path(task), headers: OWNER)
    def state(task) = task.reload.then { [ it.status, it.done_on ] }

    def assert_refused(status, code, actual)
      assert_equal [ status, code ], [ actual, response.parsed_body["error"] ]
    end
end
