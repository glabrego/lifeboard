require "test_helper"

class CommandsTest < ActionDispatch::IntegrationTest
  NEW = { name: "new", kind: "command", description: "Começa outra conversa", hint: "[nome]", aliases: %w[ reset ] }.freeze
  STATUS = { name: "status", kind: "command", description: "Mostra como está", hint: "", aliases: [] }.freeze
  PLANTS = { name: "regar-plantas", kind: "skill", description: "Rega as plantas", hint: "", aliases: [] }.freeze

  setup { @token = { "Authorization" => "Bearer #{AssistantAccess.issue}" } }

  test "the list of the assistant reaches the devices" do
    offer NEW, PLANTS
    assert_response :no_content

    first, second = saved
    assert_equal NEW.stringify_keys, first.except("id")
    assert_equal PLANTS.stringify_keys, second.except("id")
  end

  test "only what changed is sent to the devices again" do
    offer NEW, STATUS, PLANTS
    first = feed
    ids = Command.pluck(:name, :id).to_h

    offer PLANTS, NEW, STATUS
    assert_equal first["cursor"], feed["cursor"]

    offer NEW.merge(aliases: %w[ reset recomeçar ]), STATUS.merge(description: "Outra")
    changes = feed(first)["collections"]["commands"]
    assert_equal({ "new" => %w[ recomeçar reset ], "status" => [] }, changes["saved"].to_h { |command| command.values_at("name", "aliases") })
    assert_equal [ ids["regar-plantas"] ], changes["deleted"]
    assert_equal ids.except("regar-plantas"), Command.pluck(:name, :id).to_h
  end

  test "only the name and the kind are needed" do
    offer NEW
    offer NEW.slice(:name, :kind), { name: "status", kind: "command", description: nil, hint: nil, aliases: nil }
    assert_response :no_content
    assert_equal [ [ "new", "", "", [] ], [ "status", "", "", [] ] ], saved.map { |command| command.values_at("name", "description", "hint", "aliases") }
  end

  test "a list with something wrong changes nothing" do
    offer NEW, STATUS
    before = feed["cursor"]

    [
      [], [ PLANTS, PLANTS ], Array.new(Command::MOST + 1) { |number| STATUS.merge(name: "c#{number}") },
      *[
        { name: "" }, { name: "com espaço" }, { name: "Users/dona" }, { name: "a" * 101 }, { kind: "file" }, { kind: nil },
        { description: "a" * 501 }, { hint: "a" * 501 }, { aliases: [ "com espaço" ] }, { aliases: %w[ a a ] }
      ].map { |wrong| [ PLANTS, STATUS.merge(name: "outro", **wrong) ] }
    ].each do |list|
      offer(*list)
      assert_response :unprocessable_content, list.last.inspect.truncate(200)
      assert_equal before, feed["cursor"]
    end
    assert_equal %w[ new status ], Command.order(:name).pluck(:name)
  end

  test "only the assistant can send it" do
    [ {}, OWNER, @token.merge("Tailscale-User-Login" => "dona@example.com") ].each do |headers|
      put "/api/v1/assistant/commands", params: { commands: [ NEW ] }, headers: headers, as: :json
      assert_response :forbidden
    end
    assert_equal 0, Command.count
  end

  private
    def offer(*commands) = put("/api/v1/assistant/commands", params: { commands: }, headers: @token, as: :json)

    def feed(after = {})
      get "/api/v1/changes", params: { epoch: after["epoch"], since: after["cursor"] }
      response.parsed_body
    end

    def saved = feed["collections"]["commands"]["saved"]
end
