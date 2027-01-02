require "test_helper"

# What an app that is already installed counts on: docs/devices.md. A field can be added
# here, and only leaves when no installed app reads it.
class DevicesTest < ActionDispatch::IntegrationTest
  FIELDS = {
    channels: %w[ id name position read_at working doing kind instructions main ],
    messages: %w[ id channel_id author text state speech intent sent_at questions attachments ],
    questions: %w[ id open text outcome result options ],
    options: %w[ id label style chosen ],
    attachments: %w[ id kind name type bytes digest width height seconds wave transcript original ],
    commands: %w[ id name kind description hint aliases ],
    jobs: %w[ id channel_id title started_at ended_at note problem helpers ],
    helpers: %w[ id name state now now_at after started_at steps shots ],
    steps: %w[ name minutes done_at ]
  }.freeze

  test "sends what an installed app reads" do
    channel = Channel.add("horta", "Horta")
    message = channel.messages.create!(author: "assistant", text: "Regue a horta", state: "done", sent_at: Time.current)
    message.ask([ { key: "rega", text: "Criar a tarefa", options: [ { label: "Criar", value: "a", style: "primary" } ] } ])
    message.attachments.create!(device_key: SecureRandom.uuid, kind: "file", name: "horta.pdf", content_type: "application/pdf", bytes: 1, position: 1)
    Command.create!(name: "ajuda", kind: "command")
    Job.report("horta", channel: "horta", title: "Horta nova", started_at: Time.current,
      helpers: [ { name: "Canteiros", state: "working", steps: [ { name: "Medir", minutes: 20 } ] } ])

    get "/api/v1/changes"
    feed = response.parsed_body
    assert_equal 13, feed["schema"], "An installed app stops updating with another number"
    assert_empty %w[ schema epoch reset cursor more collections source assistant ] - feed.keys
    assert_empty %w[ vault ] - feed["source"].keys
    assert_empty %w[ online ] - feed["assistant"].keys

    records = feed["collections"].transform_values { |collection| collection["saved"].last }
    message = feed["collections"]["messages"]["saved"].find { |sent| sent["id"] == message.id }
    records.merge!("messages" => message, "questions" => message["questions"].first, "attachments" => message["attachments"].first)
    records["options"] = records["questions"]["options"].first
    records["helpers"] = records["jobs"]["helpers"].first
    records["steps"] = records["helpers"]["steps"].first
    FIELDS.each { |name, fields| assert_empty fields - records.fetch(name.to_s).keys, "#{name} lost a field that an installed app reads" }
  end

  test "takes what an installed app sends about notifications" do
    channel = Channel.add("horta", "Horta")
    device = { token: "0a" * 32, environment: "sandbox", secret: Base64.strict_encode64("a" * 32), breaks_focus: true }
    put "/api/v1/app_device", params: device, headers: OWNER, as: :json
    assert_response :no_content
    put "/api/v1/app_device", params: device.except(:secret), headers: OWNER, as: :json
    assert_equal [ 422, { "error" => "invalid" } ], [ response.status, response.parsed_body ]
    delete "/api/v1/app_device", params: device.slice(:token), headers: OWNER, as: :json
    assert_response :no_content

    %w[ sound silent none ].each do |alert|
      patch "/api/v1/channels/#{channel.id}", params: { alert: }, headers: OWNER, as: :json
      assert_response :no_content
      get "/api/v1/notifications", headers: OWNER
      assert_equal false, response.parsed_body["app"]
      assert_equal({ "id" => channel.id, "name" => "Horta", "alert" => alert }, response.parsed_body["channels"].sole.slice("id", "name", "alert"))
    end
    patch "/api/v1/channels/#{channel.id}", params: { alert: "loud" }, headers: OWNER, as: :json
    assert_equal [ 422, { "error" => "invalid" } ], [ response.status, response.parsed_body ]
  end
end
