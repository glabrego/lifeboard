require "test_helper"

class ConversationsTest < ActionDispatch::IntegrationTest
  setup do
    @channel = Channel.add("notas", "Notas")
    @token = { "Authorization" => "Bearer #{AssistantAccess.issue}" }
  end

  test "his message reaches the assistant until it is confirmed, and the answer reaches him" do
    say "Anota um café"
    assert_response :created
    2.times { assert_equal [ "Anota um café" ], inbox["messages"].pluck("text") }
    assert_equal "waiting", shown.sole["state"]

    confirm messages: inbox["messages"].pluck("id")
    assert_empty inbox["messages"]

    id = write("Anot", writing: true)
    assert_equal %w[ delivered writing ], shown.pluck("state")
    patch "/api/v1/assistant/messages/#{id}", params: { text: "Anotado", writing: false }, headers: @token, as: :json
    assert_equal [ "Anotado", "done", "assistant" ], shown.last.values_at("text", "state", "author")
  end

  test "sending again after a lost answer doesn't repeat the message" do
    2.times { say "Oi", key: "same" }
    assert_response :created
    assert_equal 1, Message.count
  end

  test "refuses empty messages and channels that don't exist" do
    say "   "
    assert_response :unprocessable_content
    say "Oi", key: ""
    assert_response :unprocessable_content
    post "/api/v1/channels/0/messages", params: { text: "Oi", key: "a" }, headers: OWNER, as: :json
    assert_response :not_found
  end

  test "a button is answered once, and only with one of its options" do
    write "Posso publicar?", question: { key: "clarify:1", options: [ { label: "Publicar", value: "yes", style: "primary" }, { label: "Não", value: "no" } ] }
    question = shown.sole["questions"].sole
    assert_equal [ true, [ "Publicar", "Não" ] ], [ question["open"], question["options"].pluck("label") ]
    assert_not_includes question["options"].first.keys, "value"

    answer question, 0
    assert_response :not_found
    answer question, question["options"].first["id"]
    assert_response :no_content
    answer question, question["options"].last["id"]
    assert_response :conflict

    assert_equal [ { "key" => "clarify:1", "channel" => "notas", "value" => "yes" } ], inbox["answers"]
    confirm answers: [ "clarify:1" ]
    assert_empty inbox["answers"]
    assert_equal [ true, false ], shown.sole["questions"].sole["options"].pluck("chosen")
  end

  test "a question the assistant gave up on can't be answered" do
    write "Posso?", question: { key: "approval:a.b", options: [ { label: "Sim", value: "once" } ] }
    delete "/api/v1/assistant/questions/approval:a.b", headers: @token
    assert_response :no_content
    question = shown.sole["questions"].sole
    assert_not question["open"]
    answer question, question["options"].sole["id"]
    assert_response :conflict
  end

  test "asks to stop, without losing a request made meanwhile" do
    stop = -> { post "/api/v1/channels/#{@channel.id}/stop", headers: OWNER }
    stop.call
    first = inbox["stops"]
    assert_equal [ "notas" ], first.pluck("channel")
    travel 1.second
    stop.call
    confirm stops: first
    assert_equal 1, inbox["stops"].size
    confirm stops: inbox["stops"]
    assert_empty inbox["stops"]
  end

  test "shows what the assistant is doing, only while it works" do
    channel = Channel.find_by!(key: "notas")
    doing = lambda do |what|
      put "/api/v1/assistant/channels/notas/doing", params: { doing: what }, headers: @token, as: :json
      response.status
    end
    working = lambda do |now|
      patch "/api/v1/assistant/channels/notas", params: { working: now }, headers: @token, as: :json
      assert_response :no_content
    end
    shown = -> { channel.reload.to_device.slice(:working, :doing).values }

    # Late news never say that it is working.
    assert_equal 204, doing.("searching")
    assert_equal [ false, nil ], shown.()

    working.(true)
    assert_equal [ true, nil ], shown.()
    assert_equal 204, doing.("searching")
    assert_equal [ true, "searching" ], shown.()
    # Said again, as it is while it types.
    working.(true)
    assert_equal [ true, "searching" ], shown.()
    changes = Change.count
    doing.("searching")
    assert_equal changes, Change.count
    assert_equal 422, doing.("web_search: a doença do vizinho")
    assert_equal 204, doing.("retrying")
    assert_equal [ true, "retrying" ], shown.()
    doing.(nil)
    assert_equal [ true, nil ], shown.()

    doing.("retrying")
    working.(false)
    assert_equal [ false, nil ], shown.()
    working.(true)
    assert_equal [ true, nil ], shown.()
    put "/api/v1/assistant/channels/nada/doing", params: { doing: "searching" }, headers: @token, as: :json
    assert_response :not_found
    put "/api/v1/assistant/channels/notas/doing", params: { doing: "searching" }, as: :json
    assert_response :forbidden
  end

  test "shows when the assistant is working and whether it is there" do
    assert_not feed["assistant"]["online"]
    inbox
    assert feed["assistant"]["online"]
    patch "/api/v1/assistant/channels/notas", params: { working: true }, headers: @token, as: :json
    assert feed["collections"]["channels"]["saved"].sole["working"]
    write "Pela met", writing: true

    post "/api/v1/assistant/inbox", headers: @token
    assert_equal [ { "key" => "notas", "name" => "Notas" } ], response.parsed_body["channels"]
    assert_not feed["collections"]["channels"]["saved"].sole["working"]
    assert_equal "done", shown.sole["state"]
    travel 1.minute
    assert_not feed["assistant"]["online"]
  end

  test "only the owner can write, and nobody sees the assistant's side through Tailscale" do
    post "/api/v1/channels/#{@channel.id}/messages", params: { text: "Oi", key: "a" }, headers: OWNER.except("X-Lifeboard"), as: :json
    assert_response :forbidden
    post "/api/v1/channels/#{@channel.id}/messages", params: { text: "Oi", key: "a" }, headers: OWNER.merge("Tailscale-User-Login" => "outra@example.com"), as: :json
    assert_response :forbidden

    [ {}, { "Authorization" => "Bearer errada" }, { "Authorization" => "Bearer " }, @token.merge("Tailscale-User-Login" => "dona@example.com"), @token.merge("X-Forwarded-For" => "100.64.0.1") ].each do |headers|
      get "/api/v1/assistant/inbox", headers: headers
      assert_response :forbidden
    end
    AssistantAccess.issue
    get "/api/v1/assistant/inbox", headers: @token
    assert_response :forbidden
  end

  test "the assistant can't change what he wrote" do
    say "Oi"
    patch "/api/v1/assistant/messages/#{Message.sole.id}", params: { text: "Outra coisa" }, headers: @token, as: :json
    assert_response :not_found
    assert_equal "Oi", Message.sole.text
  end

  test "an open conversation gets the news as soon as there are any" do
    cursor = feed["cursor"]
    writer = Thread.new { sleep 0.3; ActiveRecord::Base.connection_pool.with_connection { Channel.add("blog", "Blog") } }
    started = Waiting.clock
    get "/api/v1/changes", params: { epoch: Setting.epoch, since: cursor, wait: 5 }
    assert_equal [ "Blog" ], response.parsed_body["collections"]["channels"]["saved"].pluck("name")
    assert_operator Waiting.clock - started, :<, 3
  ensure
    writer&.join
  end

  test "marks a channel as read" do
    put "/api/v1/channels/#{@channel.id}/reading", headers: OWNER
    assert_response :no_content
    assert feed["collections"]["channels"]["saved"].sole["read_at"]
  end

  private
    def say(text, key: SecureRandom.uuid)
      post "/api/v1/channels/#{@channel.id}/messages", params: { text:, key: }, headers: OWNER, as: :json
    end

    def write(text, **more)
      post "/api/v1/assistant/messages", params: { channel: "notas", text:, **more }, headers: @token, as: :json
      assert_response :created
      response.parsed_body["id"]
    end

    def answer(question, option_id)
      post "/api/v1/questions/#{question["id"]}/answer", params: { option_id: }, headers: OWNER, as: :json
    end

    def confirm(**received) = put("/api/v1/assistant/inbox", params: received, headers: @token, as: :json)

    def inbox
      get "/api/v1/assistant/inbox", headers: @token
      assert_response :success
      response.parsed_body
    end

    def feed
      get "/api/v1/changes"
      response.parsed_body
    end

    def shown = feed["collections"]["messages"]["saved"]
end
