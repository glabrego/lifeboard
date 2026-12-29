require "test_helper"
require_relative "../support/google_helper"

class GoogleTest < ActionDispatch::IntegrationTest
  include GoogleHelper
  include ActiveJob::TestHelper

  test "nobody else can see or change anything" do
    connect
    read_google
    calendar = personal
    [ OWNER.merge("Tailscale-User-Login" => "outra@example.com"), OWNER.except("Tailscale-User-Login") ].each do |headers|
      requests(calendar).each do |method, path|
        public_send(method, path, headers:)
        assert_response :forbidden, "#{method} #{path}"
      end
    end
    requests(calendar).reject { |method, _| method == :get }.each do |method, path|
      public_send(method, path, headers: OWNER.except("X-Lifeboard"))
      assert_response :forbidden, "#{method} #{path}"
    end
    assert GoogleAccount.current.connected?
  end

  test "authorizes, chooses the calendars and reads them" do
    save_client
    query = authorize
    assert_equal FakeGoogle::SCOPES, query["scope"]
    assert_equal [ "code", "offline", "consent", "S256" ], query.values_at("response_type", "access_type", "prompt", "code_challenge_method")
    assert_equal settings["redirect_uri"], query["redirect_uri"]

    @google.put(PERSONAL, "dentista", summary: "Dentista", **times(Date.current, "10:00", "11:00"))
    perform_enqueued_jobs { answer(query) }
    assert_redirected_to "/aparelho?google=connected"

    assert settings["connected"]
    assert_not settings["reading"]
    assert_nil settings["problem"]
    assert_equal [ [ "Pessoal", true ], [ WORK, true ] ], settings["calendars"].map { |calendar| calendar.values_at("name", "followed") }
    assert_equal "Dentista", Event.sole.title
  end

  test "the address to return to is the public one, with its port" do
    save_client
    host! "maquina.exemplo.ts.net:8443"
    get "/api/v1/google", headers: OWNER.merge("X-Forwarded-Host" => "maquina.exemplo.ts.net:8443", "X-Forwarded-Proto" => "https")
    assert_equal "https://maquina.exemplo.ts.net:8443/api/v1/google/callback", response.parsed_body["redirect_uri"]
  end

  test "a state is good only once, for a few minutes, and only if it is the last one" do
    save_client
    query = authorize
    answer(query, state: "wrong")
    assert_redirected_to "/aparelho?google=expired"
    answer(query, state: nil)
    assert_redirected_to "/aparelho?google=expired"

    answer(query)
    assert_redirected_to "/aparelho?google=connected"
    answer(query)
    assert_redirected_to "/aparelho?google=expired"

    late = authorize
    travel 11.minutes do
      answer(late)
      assert_redirected_to "/aparelho?google=expired"
    end

    old, new = authorize, authorize
    answer(old)
    assert_redirected_to "/aparelho?google=expired"
    answer(new)
    assert_redirected_to "/aparelho?google=connected"
  end

  test "says what went wrong, and keeps the access it had" do
    connect
    get "/api/v1/google/callback", params: { state: authorize["state"], error: "access_denied" }, headers: OWNER
    assert_redirected_to "/aparelho?google=refused"

    @google.scopes = FakeGoogle::SCOPES.split.first
    answer(authorize)
    assert_redirected_to "/aparelho?google=missing_scopes"

    @google.scopes = FakeGoogle::SCOPES
    @google.gives_refresh_token = false
    answer(authorize)
    assert_redirected_to "/aparelho?google=no_refresh_token"

    GoogleAccount.current.update!(client_secret: "wrong")
    answer(authorize)
    assert_redirected_to "/aparelho?google=wrong_client"
    assert_equal "made-up-refresh", GoogleAccount.current.refresh_token
  end

  test "needs both parts of the client, and a new client needs a new permission" do
    post "/api/v1/google/authorize", headers: OWNER
    assert_equal [ 422, "missing_client" ], [ response.status, response.parsed_body["error"] ]
    patch "/api/v1/google", params: { client_id: "a", client_secret: " " }, headers: OWNER, as: :json
    assert_response :unprocessable_content

    connect
    save_client
    assert settings["connected"]
    save_client(client_id: "another")
    assert_not settings["connected"]
  end

  test "secrets are encrypted at rest, and never in an answer or in the log" do
    log = StringIO.new
    logger = ActiveSupport::Logger.new(log)
    Rails.logger.broadcast_to(logger)
    answers = [ save_client, authorize && response.body ]
    query = Rack::Utils.parse_query(URI(response.parsed_body["url"]).query)
    perform_enqueued_jobs { answer(query) }
    settings
    answers += [ response.body, get("/api/v1/changes") && response.body ]

    secrets = [ "made-up-secret", "made-up-refresh", "made-up-access" ]
    secrets.each { |secret| answers.each { |body| assert_not_includes body, secret } }
    [ *secrets, "made-up-client", "made-up-code", query["state"] ].each { |secret| assert_not_includes log.string, secret }
    assert_includes log.string, "FILTERED"

    row = GoogleAccount.connection.select_one("SELECT * FROM google_accounts").values.join(" ")
    [ "made-up-client", *secrets ].each { |secret| assert_not_includes row, secret }
    assert_equal "made-up-refresh", GoogleAccount.current.refresh_token
  ensure
    Rails.logger.stop_broadcasting_to(logger)
  end

  test "disconnecting removes the access and the events, but not what he wrote" do
    connect
    @google.add_series(WORK, "daily", [ Date.current ], "10:45", "11:15")
    read_google
    work.events.sole.edit.write(title: "Reunião do time")
    delete "/api/v1/google", headers: OWNER

    assert_not response.parsed_body["connected"]
    assert_equal [ 0, 1, 1 ], [ Event.count, EventEdit.count, Calendar.count ]
    assert_nil GoogleAccount.current.refresh_token
    assert(@google.requests.any? { |request| request[:path] == "/revoke" })

    perform_enqueued_jobs { answer(authorize) }
    assert_equal "Reunião do time", work.events.sole.edit.title
  end

  test "a calendar can have another name, and lose its events when it isn't followed" do
    connect
    @google.add_series(WORK, "daily", [ Date.current ], "10:45", "11:15")
    read_google
    patch "/api/v1/calendars/#{work.id}", params: { name: "Trabalho" }, headers: OWNER, as: :json
    assert_equal "Trabalho", response.parsed_body["name"]
    patch "/api/v1/calendars/#{work.id}", params: { name: " " }, headers: OWNER, as: :json
    assert_response :unprocessable_content

    assert_changes(-> { work.counts }, from: true, to: false) { patch "/api/v1/calendars/#{work.id}", params: { counts: false }, headers: OWNER, as: :json }
    assert_equal false, response.parsed_body["counts"]
    assert_equal 1, work.events.count

    patch "/api/v1/calendars/#{work.id}", params: { followed: false }, headers: OWNER, as: :json
    assert_empty work.events
    perform_enqueued_jobs { patch "/api/v1/calendars/#{work.id}", params: { followed: true }, headers: OWNER, as: :json }
    assert_equal 1, work.events.count
  end

  test "the feed says how old the calendars are, apart from the vault" do
    read_vault
    connect
    @google.fail(/./, 500)
    ReadGoogleJob.perform_now
    get "/api/v1/changes"
    assert_equal [ false, true ], response.parsed_body.values_at("source", "google").pluck("failing")
  end

  private
    def requests(calendar)
      [
        [ :get, "/api/v1/google" ], [ :patch, "/api/v1/google" ], [ :delete, "/api/v1/google" ], [ :post, "/api/v1/google/authorize" ],
        [ :post, "/api/v1/google/read" ], [ :get, "/api/v1/google/callback" ], [ :patch, "/api/v1/calendars/#{calendar.id}" ],
        [ :get, "/api/v1/events/1" ], [ :patch, "/api/v1/events/1" ]
      ]
    end

    def settings
      get "/api/v1/google", headers: OWNER
      assert_response :success
      response.parsed_body
    end

    def save_client(client = {})
      patch "/api/v1/google", params: { **FakeGoogle::CLIENT.symbolize_keys, **client }, headers: OWNER, as: :json
      assert_response :success
      response.body
    end

    def authorize
      post "/api/v1/google/authorize", headers: OWNER
      Rack::Utils.parse_query(URI(response.parsed_body["url"]).query)
    end

    # Goes through the page in Google, and comes back with its answer.
    def answer(query, state: query["state"])
      page = Net::HTTP.get(URI("#{@google.url}/o/oauth2/v2/auth?#{query.to_query}"))
      get "/api/v1/google/callback", params: { code: page[/code=([\w-]+)/, 1], state: }.compact, headers: OWNER
    end
end
