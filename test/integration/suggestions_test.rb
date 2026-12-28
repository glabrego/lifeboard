require "test_helper"
require_relative "../support/push_helper"
require_relative "../support/file_helper"

class SuggestionsTest < ActionDispatch::IntegrationTest
  include PushHelper
  include FileHelper
  include ActiveJob::TestHelper

  INTERRUPTED = "O Dobby reiniciou no meio, e não dá para saber se terminou. Confira antes de tentar de novo."

  setup do
    @channel = Channel.add("notas", "Notas")
    @token = { "Authorization" => "Bearer #{AssistantAccess.issue}" }
    subscribe "iphone"
  end

  test "each one is answered by itself, and has its own result" do
    suggest "luz", "agua", text: "Duas contas"
    message = shown.sole
    assert_equal [ "Duas contas", [ "**luz**", "**agua**" ] ], [ message["text"], message["questions"].pluck("text") ]
    assert_equal({ "open" => true, "outcome" => nil, "result" => nil }, message["questions"].first.slice("open", "outcome", "result"))
    assert_equal [ "Criar luz", "Depois" ], message["questions"].first["options"].pluck("label")

    tap "agua"
    assert_response :no_content
    assert_equal [ [ true, nil, nil, 0 ], [ false, nil, nil, 1 ] ], [ state("luz"), state("agua") ]
    assert_equal [ { "key" => "action:agua", "channel" => "notas", "value" => "agua" } ], answers
    confirm "agua"
    assert_empty answers

    report "agua", "running"
    assert_equal [ false, "running", nil, 1 ], state("agua")
    report "agua", "done", "Tarefa criada"
    assert_equal [ [ true, nil, nil, 0 ], [ false, "done", "Tarefa criada", 1 ] ], [ state("luz"), state("agua") ]
    tap "luz"
    assert_response :no_content
  end

  test "one that failed can be tapped again, and is delivered again" do
    suggest "luz"
    tap "luz"
    confirm "luz"
    report "luz", "running"
    report "luz", "failed", "A nota mudou"
    assert_equal [ true, "failed", "A nota mudou", 0 ], state("luz")
    assert_empty answers

    tap "luz", option: 1
    assert_response :no_content
    assert_equal [ false, nil, nil, 1 ], state("luz")
    assert_equal [ "depois" ], answers.pluck("value")
    confirm "luz"
    report "luz", "running"
    report "luz", "done", "Pronto"
    assert_equal [ false, "done", "Pronto", 1 ], state("luz")
  end

  test "with two devices tapping at once only the first counts, also after a failure" do
    suggest "luz"
    2.times do
      # Both read it before either one answers.
      first, second = Array.new(2) { Question.sole.tap { |question| question.options.load } }
      first.answer(first.options.first)
      assert_raises(Question::Closed) { second.answer(second.options.last) }
      assert_equal [ true, false ], Question.sole.options.map(&:chosen)
      confirm "luz"
      report "luz", "failed", "Não deu"
    end
  end

  test "one that is done is over, whatever comes later" do
    suggest "luz", "agua", "gas"
    tap "luz"
    confirm "luz"
    report "luz", "running"
    report "luz", "done", "Pronto"
    # He did it somewhere else, without tapping here or before the tap was delivered.
    report "agua", "done", "Feito por fora"
    tap "gas"
    report "gas", "done", "Feito por fora"
    assert_empty answers

    { "luz" => [ "Pronto", 1 ], "agua" => [ "Feito por fora", 0 ], "gas" => [ "Feito por fora", 1 ] }.each do |name, (result, chosen)|
      report name, "running"
      report name, "failed", "Atrasada"
      report name, "done", "Repetida"
      remove name
      tap name
      assert_response :conflict
      assert_equal [ false, "done", result, chosen ], state(name)
    end
    start_over
    assert_equal [ "done" ], shown.sole["questions"].pluck("outcome").uniq
  end

  test "one that failed can still be done" do
    suggest "luz"
    report "luz", "failed", "Não deu"
    assert_equal [ true, "failed", "Não deu", 0 ], state("luz")
    report "luz", "running"
    assert_equal [ true, "failed", "Não deu", 0 ], state("luz")
    report "luz", "done", "Pronto"
    assert_equal [ false, "done", "Pronto", 0 ], state("luz")
  end

  test "one that was closed never opens again, but what happened is told" do
    suggest "luz", "agua"
    remove "luz"
    report "luz", "running"
    assert_equal [ false, nil, nil, 0 ], state("luz")
    report "luz", "failed", "Não deu"
    assert_equal [ false, "failed", "Não deu", 0 ], state("luz")
    tap "luz"
    assert_response :conflict

    remove "agua"
    report "agua", "done", "Pronto"
    assert_equal [ false, "done", "Pronto", 0 ], state("agua")
  end

  test "closing has no effect on one that he tapped" do
    suggest "luz"
    tap "luz"
    remove "luz"
    assert_equal [ "luz" ], answers.pluck("value")
    confirm "luz"
    report "luz", "running"
    remove "luz"
    assert_response :no_content
    assert_equal [ false, "running", nil, 1 ], state("luz")
    report "luz", "failed", "Não deu"
    assert_equal [ true, "failed", "Não deu", 0 ], state("luz")
  end

  test "closing at the moment of a tap doesn't lose it" do
    suggest "luz"
    late = Question.sole.tap { |question| question.options.load }
    tap "luz"
    late.close
    assert_equal [ "luz" ], answers.pluck("value")
  end

  test "a failure told twice doesn't forget the tap that came in between" do
    suggest "luz"
    tap "luz"
    confirm "luz"
    report "luz", "running"
    report "luz", "failed", "Não deu"
    tap "luz"
    report "luz", "failed", "Não deu"
    assert_equal [ false, nil, nil, 1 ], state("luz")
    assert_equal [ "luz" ], answers.pluck("value")
  end

  test "one that is running isn't delivered again when the confirmation was lost" do
    suggest "luz"
    tap "luz"
    report "luz", "running"
    assert_empty answers
    report "luz", "failed", "Não deu"
    assert state("luz").first
  end

  test "when the assistant starts again, what it isn't running anymore has failed" do
    suggest "rodando", "na-fila", "perdida", "sem-resposta", "aberta", "sem-entrega"
    %w[ rodando na-fila perdida sem-resposta sem-entrega ].each { |name| tap name }
    confirm "na-fila", "perdida", "sem-resposta"
    report "rodando", "running"
    report "perdida", "running"

    start_over running: %w[ action:rodando action:na-fila action:outra ]
    assert_equal [ [ false, "running", nil, 1 ], [ false, nil, nil, 1 ] ], [ state("rodando"), state("na-fila") ]
    assert_equal [ [ true, "failed", INTERRUPTED, 0 ] ] * 2, [ state("perdida"), state("sem-resposta") ]
    assert_equal [ [ true, nil, nil, 0 ], [ false, nil, nil, 1 ] ], [ state("aberta"), state("sem-entrega") ]
    assert_equal [ "sem-entrega" ], answers.pluck("value")

    # Without a list, as before this version.
    start_over
    assert_equal [ true, "failed", INTERRUPTED, 0 ], state("rodando")
    # The end that nobody expected anymore.
    report "rodando", "done", "Pronto"
    assert_equal [ false, "done", "Pronto", 0 ], state("rodando")
  end

  test "what the assistant has in line isn't delivered again when the confirmation was lost" do
    suggest "luz"
    tap "luz"
    start_over running: [ "action:luz" ]
    assert_empty answers
    assert_equal [ false, nil, nil, 1 ], state("luz")
  end

  test "a question of before isn't touched by any of this" do
    write "Posso?", question: { key: "approval:1", options: [ { label: "Sim", value: "once" } ] }
    question = Question.sole
    question.answer(question.options.sole)
    put "/api/v1/assistant/inbox", params: { answers: [ "approval:1" ] }, headers: @token, as: :json
    start_over
    patch "/api/v1/assistant/questions/approval:1", params: { outcome: "failed", result: "Não" }, headers: @token, as: :json
    assert_response :not_found
    assert_equal({ "open" => false, "text" => nil, "outcome" => nil, "result" => nil }, shown.sole["questions"].sole.slice("open", "text", "outcome", "result"))
    assert shown.sole["questions"].sole["options"].sole["chosen"]
  end

  test "can come without a text of the message, and with files" do
    file = upload(photo(40, 30), path: "/api/v1/assistant/attachments", headers: @token)
    suggest "luz", text: "", attachments: [ file ]
    assert_equal [ [ "**luz**" ], 1 ], [ shown.sole["questions"].pluck("text"), shown.sole["attachments"].size ]
    assert_not Message.sole.quiet

    # Another photo doesn't go to a message with buttons, nor the other way around.
    write "", attachments: [ upload(photo(40, 30), path: "/api/v1/assistant/attachments", headers: @token) ]
    suggest "agua", text: "", attachments: [ upload(photo(40, 30), path: "/api/v1/assistant/attachments", headers: @token) ]
    assert_equal [ 1, 0, 1 ], shown.map { |message| message["questions"].size }
    assert_not Message.last.quiet
  end

  test "refuses what is too much, incomplete or repeated, and keeps nothing of it" do
    fine = suggestion("luz")
    [
      Array.new(26) { |index| suggestion("s#{index}") }, [ { **fine, options: fine[:options] * 6 } ], [ { **fine, options: [] } ],
      [ { **fine, text: "a" * 2001 } ], [ { **fine, text: " " } ], [ fine.except(:text) ], [ fine.except(:key) ],
      [ { **fine, options: [ { label: "a" * 101, value: "luz" } ] } ], [ { **fine, options: [ { label: "Criar", value: "a" * 101 } ] } ], [ fine, fine ]
    ].each do |questions|
      post "/api/v1/assistant/messages", params: { channel: "notas", text: "", questions: }, headers: @token, as: :json
      assert_response :unprocessable_content, questions.first.inspect.truncate(100)
    end
    assert_equal [ 0, 0 ], [ Message.count, Question.count ]

    write "", questions: Array.new(25) { |index| suggestion("s#{index}") }
    assert_equal (0...25).map { |index| "**s#{index}**" }, shown.sole["questions"].pluck("text")
  end

  test "a long result is cut, and one that makes no sense is refused" do
    suggest "luz"
    tap "luz"
    report "luz", "done", "á" * 5000
    assert_equal [ 500, "á…" ], state("luz")[2].then { |result| [ result.size, result.last(2) ] }

    suggest "agua"
    patch "/api/v1/assistant/questions/action:agua", params: { outcome: "talvez" }, headers: @token, as: :json
    assert_response :unprocessable_content
    patch "/api/v1/assistant/questions/action:nada", params: { outcome: "done" }, headers: @token, as: :json
    assert_response :not_found
    patch "/api/v1/assistant/questions/action:agua", params: { outcome: "done" }, headers: OWNER, as: :json
    assert_response :forbidden
    assert_equal [ true, nil, nil, 0 ], state("agua")
  end

  test "a message with suggestions is one notification, at once, and the end of them is none" do
    working true
    suggest "luz", "agua", text: "Duas **contas**"
    assert_equal [ "Duas contas" ], told
    tap "luz"
    confirm "luz"
    report "luz", "running"
    report "luz", "done", "Pronto"
    report "agua", "failed", "Não deu"
    assert_empty told
    working false
    assert_empty told
  end

  test "without a text, tells the first suggestion, and what is covered stays covered" do
    write "", questions: [ { **suggestion("luz"), text: "A senha é ||girassol||, **anota**?" }, suggestion("agua") ],
      attachments: [ upload(photo(40, 30), path: "/api/v1/assistant/attachments", headers: @token) ]
    assert_equal [ "A senha é ▒▒▒, anota?" ], told
  end

  test "tells while one of them is open, and nothing when none is" do
    suggest "luz", "agua"
    tap "luz"
    assert_equal [ "luz" ], told

    # Also when there was something just before it.
    write "Bom dia"
    suggest "gas", "net"
    tap "gas"
    remove "net"
    assert_empty told
    working false
    assert_empty told
  end

  test "the log has no text, label or result" do
    log = StringIO.new
    logger = ActiveSupport::Logger.new(log)
    Rails.logger.broadcast_to(logger)
    write "", questions: [ { key: "action:luz", text: "Segredo um", options: [ { label: "Segredo dois", value: "luz" } ] } ]
    tap "luz"
    report "luz", "failed", "Segredo três"
    confirm "luz"
    report "luz", "failed", "Segredo três"
    assert_equal "Segredo três", state("luz")[2]
    assert_includes log.string, "action:luz"
    assert_not_includes log.string, "Segredo"
  ensure
    Rails.logger.stop_broadcasting_to(logger)
  end

  private
    def suggestion(name)
      { key: "action:#{name}", text: "**#{name}**", options: [ { label: "Criar #{name}", value: name, style: "primary" }, { label: "Depois", value: "depois" } ] }
    end

    def suggest(*names, text: "", **more) = write(text, questions: names.map { |name| suggestion(name) }, **more)

    def write(text, **more)
      post "/api/v1/assistant/messages", params: { channel: "notas", text:, **more }, headers: @token, as: :json
      assert_response :created
    end

    def tap(name, option: 0)
      question = Question.find_by!(key: "action:#{name}")
      post "/api/v1/questions/#{question.id}/answer", params: { option_id: question.options[option].id }, headers: OWNER, as: :json
    end

    def report(name, outcome, result = nil)
      patch "/api/v1/assistant/questions/action:#{name}", params: { outcome:, result: }.compact, headers: @token, as: :json
      assert_response :no_content
    end

    def remove(name) = delete("/api/v1/assistant/questions/action:#{name}", headers: @token)

    def start_over(**params)
      post "/api/v1/assistant/inbox", params:, headers: @token, as: :json
      assert_response :success
    end

    def confirm(*names) = put("/api/v1/assistant/inbox", params: { answers: names.map { |name| "action:#{name}" } }, headers: @token, as: :json)

    def answers
      get "/api/v1/assistant/inbox", headers: @token
      response.parsed_body["answers"]
    end

    def working(working) = patch("/api/v1/assistant/channels/notas", params: { working: }, headers: @token, as: :json)

    # Open, outcome, result and how many options are chosen.
    def state(name)
      id = Question.find_by!(key: "action:#{name}").id
      question = shown.flat_map { |message| message["questions"] }.find { |shown| shown["id"] == id }
      [ *question.values_at("open", "outcome", "result"), question["options"].count { |option| option["chosen"] } ]
    end

    def shown
      get "/api/v1/changes"
      response.parsed_body["collections"]["messages"]["saved"]
    end

    # The notifications since the last time.
    def told
      perform_enqueued_jobs while enqueued_jobs.any?
      @push.received.map { |notification| notification["body"] }.tap { @push.received.clear }
    end
end
