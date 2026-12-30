require "test_helper"

class TasksTest < ActionDispatch::IntegrationTest
  NOTE = <<~MARKDOWN
    ---
    type: area
    ---

    ## Tarefas

    - [ ] Podar a roseira 📅 2030-01-09
      Só os galhos secos.
    - [ ] Regar 🔁 every day when done 📅 2030-01-10

    ## Notas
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
    @task = Task.find_by!(text: "Podar a roseira")
    @project = @task.project
  end

  teardown do
    Rails.configuration.x.vault_path = @path
    @vault.rmtree
  end

  test "postpones a task, which is still the same one" do
    assert_equal 204, postpone("2030-01-14")
    assert_equal NOTE.sub("2030-01-09", "2030-01-14"), @note.read
    assert_equal Date.new(2030, 1, 14), @task.reload.due_on

    # Trying again after losing the connection changes nothing.
    assert_equal 204, postpone("2030-01-14")
    assert_equal NOTE.sub("2030-01-09", "2030-01-14"), @note.read
  end

  test "doesn't postpone what changed in the vault, a routine, or to a day that isn't one" do
    assert_refused 422, "unsupported_task", postpone("2030-01-14", Task.find_by!(text: "Regar", status: "open"))
    [ "2030-01-09", "2030-02-30", "amanhã", nil, [ "2030-01-14" ] ].each { |date| assert_refused 422, "invalid_date", postpone(date) }
    assert_equal NOTE, @note.read

    @note.write(NOTE.sub("2030-01-09", "2030-01-12"))
    assert_refused 409, "changed_in_vault", postpone("2030-01-14")
    assert_equal NOTE.sub("2030-01-09", "2030-01-12"), @note.read
    assert_equal Date.new(2030, 1, 12), @task.reload.due_on
  end

  test "creates a task in the note of the project" do
    assert_equal 204, create(text: "Colher os tomates", priority: "medium", due_on: "2030-01-14")
    assert_equal NOTE.sub("when done 📅 2030-01-10\n", "when done 📅 2030-01-10\n- [ ] Colher os tomates 🔼 📅 2030-01-14\n"), @note.read
    task = @project.tasks.find_by!(text: "Colher os tomates")
    assert_equal [ "open", "medium", Date.new(2030, 1, 14) ], [ task.status, task.priority, task.due_on ]

    assert_refused 409, "already_there", create(text: "Colher os tomates", priority: "medium", due_on: "2030-01-14")
    assert_equal 204, create(text: "Sem data", priority: nil, due_on: nil)
    assert_includes @note.read, "- [ ] Sem data\n\n## Notas\n"
    assert_empty read_vault(@vault)
  end

  test "creates nothing that isn't clear" do
    [ { text: " " }, { text: [ "Colher" ] }, { text: "Colher", priority: "urgent" } ].each { |task| assert_refused 422, "invalid_task", create(**task) }
    assert_refused 422, "invalid_date", create(text: "Colher", due_on: "2030-01-09")
    assert_equal 404, post("/api/v1/projects/0/tasks", params: { text: "Colher" }, headers: OWNER, as: :json)
    assert_equal NOTE, @note.read
  end

  test "only the owner can" do
    [ {}, OWNER.except("X-Lifeboard"), OWNER.merge("Tailscale-User-Login" => "outra@example.com") ].each do |headers|
      assert_refused 403, "forbidden", patch(api_v1_task_path(@task), params: { due_on: "2030-01-14" }, headers:, as: :json)
      assert_refused 403, "forbidden", post(api_v1_project_tasks_path(@project), params: { text: "Colher" }, headers:, as: :json)
    end
    assert_equal NOTE, @note.read
  end

  private
    def postpone(due_on, task = @task) = patch(api_v1_task_path(task), params: { due_on: }, headers: OWNER, as: :json)
    def create(**task) = post(api_v1_project_tasks_path(@project), params: task, headers: OWNER, as: :json)

    def assert_refused(status, code, actual)
      assert_equal [ status, code ], [ actual, response.parsed_body["error"] ]
    end
end
