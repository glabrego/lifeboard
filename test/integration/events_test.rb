require "test_helper"
require_relative "../support/google_helper"

class EventsTest < ActionDispatch::IntegrationTest
  include GoogleHelper

  TODAY = Date.new(2030, 1, 10)

  setup do
    travel_to Time.zone.parse("2030-01-10 09:00")
    connect
    @google.put(PERSONAL, "dentista", summary: "Dentista", location: "Rua A", attendees: [ { email: "fulano@example.com" } ], **times(TODAY, "10:00", "11:00"))
    @google.put(PERSONAL, "viagem", summary: "Viagem", start: { date: "2030-02-15" }, end: { date: "2030-02-18" })
    @google.add_series(PERSONAL, "natacao", [ TODAY, TODAY + 7 ], "19:00", "20:00", summary: "Natação")
    @google.add_series(WORK, "daily", [ TODAY, TODAY + 1 ], "10:45", "11:15")
    read_google
    @google.requests.clear
  end

  test "a title is for the whole series, or for one day, and can be removed" do
    first, second = work.events.order(:starts_at).to_a
    change first, scope: "series", edit: { title: " Reunião do time ", location: "", note: "Levar a pauta" }
    assert_response :no_content
    change second, scope: "day", edit: { title: "Retrospectiva" }

    assert_equal [ [ nil, "Reunião do time", nil, "Levar a pauta" ], [ second.external_id, "Retrospectiva", nil, nil ] ],
      EventEdit.order(:id).map { |edit| edit.to_device.values_at(:external_id, :title, :location, :note) }
    assert_empty @google.requests

    change second, scope: "day", edit: { title: "" }
    assert_equal 1, EventEdit.count
  end

  test "nothing of a calendar that only shares when he is busy is changed in Google" do
    change work.events.first, scope: "day", changes: { title: "Não" }, shown: {}
    assert_equal [ 422, "read_only" ], [ response.status, error ]
    assert_empty @google.requests
  end

  test "changes only these fields in Google, and tells the guests" do
    event = find("dentista")
    change event, scope: "day", changes: { title: "Dentista da Beltrana", starts_at: "2030-01-10T13:30:00Z" }, shown: event.content, edit: { title: "No", note: "Levar exames" }
    assert_response :no_content

    patch = patches.sole
    assert_equal({ "summary" => "Dentista da Beltrana", "start" => { "dateTime" => "2030-01-10T13:30:00Z", "timeZone" => "America/Sao_Paulo" } }, JSON.parse(patch[:body]))
    assert_equal "all", patch[:query]["sendUpdates"]
    assert patch[:if_match].present?
    assert_equal [ "Dentista da Beltrana", "2030-01-10T13:30:00Z" ], event.reload.content.values_at(:title, :starts_at)
    assert_equal [ nil, "Levar exames" ], EventEdit.sole.then { |edit| [ edit.title, edit.note ] }
  end

  test "whole days stay dates, and other time zones stay as they were" do
    trip = find("viagem")
    change trip, scope: "day", changes: { ends_at: "2030-02-19" }, shown: trip.content
    assert_equal({ "end" => { "date" => "2030-02-19" } }, JSON.parse(patches.sole[:body]))
    assert_equal [ "2030-02-15", "2030-02-19" ], trip.reload.content.values_at(:starts_at, :ends_at)

    zone = { timeZone: "America/New_York" }
    @google.put(PERSONAL, "ny", summary: "NY", start: { dateTime: "2030-03-09T09:00:00-05:00", **zone }, end: { dateTime: "2030-03-09T10:00:00-05:00", **zone })
    read_google
    call = find("ny")
    # Two days later, after the clocks changed there.
    change call, scope: "day", changes: { starts_at: "2030-03-11T13:00:00Z", ends_at: "2030-03-11T14:00:00Z" }, shown: call.content
    assert_equal({ "dateTime" => "2030-03-11T13:00:00Z", "timeZone" => "America/New_York" }, JSON.parse(patches.last[:body])["start"])
  end

  test "refuses to change what isn't as it was shown, and brings what is there now" do
    event = find("dentista")
    shown = event.content
    @google.put(PERSONAL, "dentista", summary: "Mudou no Google")
    change event, scope: "day", changes: { title: "Outro" }, shown:, edit: { note: "Não guardar" }

    assert_equal [ 409, "changed" ], [ response.status, error ]
    assert_equal "Mudou no Google", event.reload.title
    assert_empty patches
    assert_equal 0, EventEdit.count
  end

  test "refuses when it changes in the last moment" do
    event = find("dentista")
    @google.fail(/none/, 500)
    client = Google::Client.new
    google = @google
    client.define_singleton_method(:patch_event) do |*arguments|
      google.put(PERSONAL, "dentista", summary: "No último segundo")
      super(*arguments)
    end
    changed = assert_raises(Google::Error) { Google::EventChange.new(event, client).apply({ title: "Outro" }, shown: event.content) }
    assert_equal "changed", changed.code
    assert_equal "No último segundo", event.reload.title
  end

  test "an event deleted in Google is removed here too" do
    event = find("dentista")
    @google.cancel(PERSONAL, "dentista")
    change event, scope: "day", changes: { title: "Outro" }, shown: event.content
    assert_equal [ 409, "deleted" ], [ response.status, error ]
    assert_not Event.exists?(event.id)
  end

  test "changes the title of the whole series, even on a day that had its own, but not the times" do
    first, second = personal.events.where("external_id LIKE 'natacao%'").order(:starts_at).to_a
    change first, scope: "day", changes: { title: "Natação no mar" }, shown: first.content
    assert_equal "Natação", @google.item(PERSONAL, second.external_id)["summary"]

    change first, scope: "series", changes: { title: "Piscina" }, shown: first.reload.content
    assert_response :no_content
    read_google
    assert_equal [ "Piscina" ] * 2, [ first, second ].map { |event| event.reload.title }

    change first, scope: "series", changes: { starts_at: "2030-01-10T21:00:00Z" }, shown: first.content
    assert_equal [ 422, "times_of_series" ], [ response.status, error ]
  end

  test "refuses an end before the start" do
    event = find("dentista")
    change event, scope: "day", changes: { ends_at: "2030-01-10T12:00:00Z" }, shown: event.content
    assert_equal [ 422, "invalid_times" ], [ response.status, error ]
    trip = find("viagem")
    change trip, scope: "day", changes: { ends_at: "2030-02-15" }, shown: trip.content
    assert_equal [ 422, "invalid_times" ], [ response.status, error ]
    assert_empty patches
  end

  test "says why an event can't be changed, and whether there are guests" do
    assert_equal({ "locked" => nil, "repeats" => false, "guests" => true }, conditions("dentista"))
    assert_equal({ "locked" => nil, "repeats" => true, "guests" => false }, conditions("natacao_20300110T220000Z"))

    { { eventType: "fromGmail" } => "from_gmail", { eventType: "birthday" } => "special", { eventType: "default", organizer: { self: false } } => "other_organizer" }.each do |fields, reason|
      @google.put(PERSONAL, "viagem", fields)
      assert_equal reason, conditions("viagem")["locked"]
      change find("viagem"), scope: "day", changes: { title: "Não" }, shown: find("viagem").content
      assert_equal [ 422, reason ], [ response.status, error ]
    end
    @google.put(PERSONAL, "viagem", guestsCanModify: true)
    assert_nil conditions("viagem")["locked"]

    @google.add_calendar(PERSONAL, accessRole: "reader")
    assert_equal "read_only", conditions("dentista")["locked"]
    assert_empty patches
  end

  test "says when Google can't be reached or took the permission back" do
    event = find("dentista")
    @google.revoked = true
    get "/api/v1/events/#{event.id}", headers: OWNER
    assert_equal [ 424, "revoked" ], [ response.status, error ]

    GoogleAccount.current.update!(refresh_token: "made-up-refresh")
    @google.stop
    change event, scope: "day", changes: { title: "Outro" }, shown: event.content
    assert_equal [ 424, "unreachable" ], [ response.status, error ]
    assert_equal "Dentista", event.reload.title
  end

  test "an event that isn't here isn't found" do
    get "/api/v1/events/0", headers: OWNER
    assert_equal [ 404, "deleted" ], [ response.status, error ]
  end

  private
    def find(external_id) = Event.find_by!(external_id:)
    def error = response.parsed_body["error"]
    def patches = @google.requests.select { |request| request[:method] == "PATCH" }
    def change(event, body) = patch("/api/v1/events/#{event.id}", params: body, headers: OWNER, as: :json)

    def conditions(external_id)
      get "/api/v1/events/#{find(external_id).id}", headers: OWNER
      response.parsed_body
    end
end
