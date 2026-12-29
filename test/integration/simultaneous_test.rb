require "test_helper"

# Requests at the same moment, each with its own connection to the database.
class SimultaneousTest < ActionDispatch::IntegrationTest
  self.use_transactional_tests = false

  setup { @main = Channel.add("geral", "Geral") }
  teardown { [ Message, Channel, Change, Setting, AssistantAccess ].each(&:delete_all) }

  test "a channel is created once" do
    answers = four_times("/api/v1/channels", kind: "channel", name: "Receitas", key: "a")
    assert_equal [ [ 201, { "id" => Channel.last.id } ] ], answers.uniq
    assert_equal %w[ geral receitas ], Channel.pluck(:key)
  end

  test "so is a temporary conversation" do
    answers = four_times("/api/v1/channels", kind: "temporary", message: { text: "Oi", key: "a" })
    assert_equal [ [ 201, { "id" => Channel.last.id, "message_id" => Message.sole.id } ] ], answers.uniq
    assert_equal 2, Channel.count
  end

  test "and a capture" do
    answers = four_times("/api/v1/captures", intent: "task", text: "Oi", key: "a")
    assert_equal [ [ 201, { "id" => Message.sole.id, "channel_id" => @main.id } ] ], answers.uniq
  end

  test "nothing is left in a channel that is being deleted" do
    recipes = Channel.add("receitas", "Receitas")
    token = { "Authorization" => "Bearer #{AssistantAccess.issue}" }
    his, answer = nil
    together do
      his = send_later("/api/v1/channels/#{recipes.id}/messages", { text: "Bolo", key: "a" })
      answer = send_later("/api/v1/assistant/messages", { channel: "receitas", text: "Pronto" }, headers: token)
      # Both have started, and can't write yet.
      sleep 0.3
      recipes.remove
    end
    assert_equal [ 404, 201 ], [ his, answer ].map { |request| request.value.first }
    assert_equal [ [ @main.id, "Pronto" ] ], Message.pluck(:channel_id, :text)
  end

  private
    # All of them look for the same thing before any of them can write.
    def four_times(path, **params)
      requests = together { Array.new(4) { send_later(path, params) }.tap { sleep 0.3 } }
      requests.map(&:value)
    end

    # Nobody else can write until the block ends.
    def together
      Channel.transaction do
        @main.touch
        yield
      end
    end

    def send_later(path, params, headers: OWNER)
      Thread.new do
        session = open_session
        session.post path, params:, headers:, as: :json
        [ session.response.status, session.response.parsed_body ]
      end
    end
end
