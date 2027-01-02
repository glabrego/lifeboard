require "test_helper"

# What the native app asks for to get notifications. See docs/decisions/0041-notifications-of-the-app.md
class AppDevicesTest < ActionDispatch::IntegrationTest
  TOKEN = ("0a1b" * 16).freeze
  DEVICE = { token: TOKEN, environment: "sandbox", secret: Base64.strict_encode64("made-up secret of thirty-two byt"), breaks_focus: true }.freeze

  setup { @channel = Channel.add("notas", "Notas") }

  test "a device is kept once, and the same token replaces the rest" do
    keep DEVICE
    assert_response :no_content
    device = AppDevice.sole
    assert_equal DEVICE, device.slice(*DEVICE.keys).symbolize_keys

    other = Base64.strict_encode64("another made-up secret, 32 bytes")
    keep token: TOKEN.upcase, environment: "production", secret: other, breaks_focus: false
    assert_response :no_content
    assert_equal [ TOKEN, "production", other, false ], AppDevice.sole.then { |kept| [ kept.token, kept.environment, kept.secret, kept.breaks_focus ] }

    keep **DEVICE, token: "ff" * 32
    assert_equal 2, AppDevice.count
  end

  test "refuses what couldn't be used" do
    wrong = {
      token: [ nil, "", "abc", "0a" * 8, "zz" * 32, "#{TOKEN}\n", "../#{TOKEN}", [ TOKEN ] ], environment: [ nil, "", "development" ],
      secret: [ nil, "", "not base64!", Base64.strict_encode64("short"), DEVICE[:secret] + "\n" ]
    }
    wrong.each do |name, values|
      values.each do |value|
        keep **DEVICE, name => value
        assert_response :unprocessable_content, "#{name} #{value.inspect}"
        assert_equal({ "error" => "invalid" }, response.parsed_body)
      end
    end
    assert_empty AppDevice.all
  end

  test "a device is forgotten, also when it isn't there" do
    keep DEVICE
    [ "ff" * 32, nil, TOKEN.upcase, TOKEN ].zip([ 1, 1, 0, 0 ]).each do |token, left|
      delete "/api/v1/app_device", params: { token: }, headers: OWNER, as: :json
      assert_response :no_content
      assert_equal left, AppDevice.count
    end
  end

  test "token, secret and the key of Apple are encrypted at rest" do
    keep DEVICE
    AppleKey.create!(pem: "made-up pem", key_id: "MADEUPKEY1", team_id: "MADEUPTEAM")
    rows = %w[ app_devices apple_keys ].map { |table| AppDevice.connection.select_one("SELECT * FROM #{table}").values.join(" ") }.join
    [ TOKEN, DEVICE[:secret], "made-up pem", "MADEUPKEY1", "MADEUPTEAM" ].each { |value| assert_not_includes rows, value }
  end

  test "the settings say whether the server can notify the app" do
    settings = -> { get("/api/v1/notifications", headers: OWNER) && response.parsed_body }
    assert_equal false, settings.call["app"]
    AppleKey.create!(pem: "made-up pem", key_id: "MADEUPKEY1", team_id: "MADEUPTEAM")
    assert_equal true, settings.call["app"]
  end

  test "a channel has sound, is silent or has none, and the switch of the web follows" do
    before = Change.maximum(:id)
    assert_equal [ "sound", true ], chosen
    { { alert: "silent" } => [ "silent", true ], { alert: "none" } => [ "none", false ], { alert: "sound" } => [ "sound", true ],
      { notifies: false } => [ "none", false ], { notifies: true } => [ "sound", true ] }.each do |params, expected|
      change params
      assert_response :no_content
      assert_equal expected, chosen, params.inspect
    end

    # On is also how the web shows a silent one, so it stays as he left it in the app.
    change alert: "silent"
    change notifies: true
    assert_equal [ "silent", true ], chosen
    assert_equal before, Change.maximum(:id)
  end

  test "refuses another way to notify, with everything that came with it" do
    before = Change.maximum(:id)
    [ "loud", "", nil, true, [ "sound" ] ].each do |alert|
      change alert:, name: "Ideias"
      assert_response :unprocessable_content, alert.inspect
      assert_equal({ "error" => "invalid" }, response.parsed_body)
    end
    assert_equal [ "Notas", "sound", before ], [ @channel.reload.name, @channel.alert, Change.maximum(:id) ]
  end

  test "nobody else can, and pages of other sites can't either" do
    requests = [ [ :put, "/api/v1/app_device" ], [ :delete, "/api/v1/app_device" ], [ :patch, "/api/v1/channels/#{@channel.id}" ] ]
    strangers = [ OWNER.merge("Tailscale-User-Login" => "outra@example.com"), OWNER.except("Tailscale-User-Login"), OWNER.except("X-Lifeboard") ]
    keep DEVICE
    requests.product(strangers).each do |(method, path), headers|
      public_send(method, path, params: { **DEVICE, secret: Base64.strict_encode64("x" * 32), alert: "none" }, headers:, as: :json)
      assert_response :forbidden, "#{method} #{path}"
    end
    assert_equal [ DEVICE[:secret], "sound" ], [ AppDevice.sole.secret, @channel.reload.alert ]
  end

  test "the log has neither the token nor the secret" do
    log = StringIO.new
    logger = ActiveSupport::Logger.new(log)
    Rails.logger.broadcast_to(logger)
    keep DEVICE
    keep **DEVICE, environment: "wrong"
    delete "/api/v1/app_device", params: { token: TOKEN }, headers: OWNER, as: :json
    assert_includes log.string, "app_device"
    DEVICE.values_at(:token, :secret).each { |value| assert_not log.string.include?(value), "The log has #{value}" }
  ensure
    Rails.logger.stop_broadcasting_to(logger)
  end

  test "the assistant says what is a reminder and what asks for permission" do
    token = { "Authorization" => "Bearer #{AssistantAccess.issue}" }
    marks = ->(**params) do
      post "/api/v1/assistant/messages", params: { channel: "notas", text: "Regar a horta", **params }, headers: token, as: :json
      assert_response :created
      Message.find(response.parsed_body["id"]).then { |message| [ message.reminder, message.permission, message.asking ] }
    end
    assert_equal [ false, false, false ], marks.call
    assert_equal [ true, false, false ], marks.call(reminder: true)
    assert_equal [ false, true, false ], marks.call(permission: true)
    assert_equal [ false, false, true ], marks.call(waiting: true)
  end

  private
    def keep(params) = put("/api/v1/app_device", params:, headers: OWNER, as: :json)
    def change(params) = patch("/api/v1/channels/#{@channel.id}", params:, headers: OWNER, as: :json)

    def chosen
      get "/api/v1/notifications", headers: OWNER
      response.parsed_body["channels"].sole.values_at("alert", "notifies")
    end
end
