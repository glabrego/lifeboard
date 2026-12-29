require "test_helper"
require_relative "../../support/google_helper"

class Google::ReaderTest < ActiveSupport::TestCase
  include GoogleHelper

  TODAY = Date.new(2030, 1, 10)

  setup do
    travel_to Time.zone.parse("2030-01-10 09:00")
    connect
    @google.put(PERSONAL, "dentista", summary: "Dentista", location: "Rua dos Exemplos, 123", **times(TODAY, "10:00", "11:00"))
    @google.add_series(WORK, "daily", [ TODAY, TODAY + 1 ], "10:45", "11:15", summary: "Never shared")
  end

  test "reads both kinds of calendar" do
    read_google

    assert_equal [ [ "Pessoal", "details" ], [ WORK, "busy" ] ], Calendar.order(:id).pluck(:name, :kind)
    assert_equal({ title: "Dentista", location: "Rua dos Exemplos, 123", starts_at: "2030-01-10T13:00:00Z", ends_at: "2030-01-10T14:00:00Z" }, personal.events.sole.content)
    assert_equal [ "daily_20300110T134500Z", "daily_20300111T134500Z" ], work.events.pluck(:external_id).sort
    assert_equal [ [ "daily@example.com", nil ] ], work.events.distinct.pluck(:series_id, :title)
  end

  test "follows only the main calendar and the ones that share when he is busy, and never undoes a choice or a name" do
    @google.add_calendar("feriados", accessRole: "reader")
    read_google
    assert_equal [ PERSONAL, WORK ], Calendar.followed.order(:id).pluck(:external_id)
    assert_equal [ PERSONAL, WORK ], Calendar.where(counts: true).order(:id).pluck(:external_id)

    personal.update!(name: "Minha", followed: false, counts: false)
    read_google(full: true)
    assert_equal [ "Minha", false, false ], [ personal.name, personal.followed, personal.counts ]
  end

  test "asks for a period first and then only for what changed, in every page" do
    @google.page_size = 1
    read_google
    first = lists(WORK)
    assert_equal [ nil, "1" ], first.pluck("pageToken")
    assert_equal [ "2029-01-10T12:00:00Z", "2030-07-09T12:00:00Z" ], first.last.values_at("timeMin", "timeMax")

    @google.put(WORK, "daily_20300110T134500Z", times(TODAY, "11:00", "11:30"))
    @google.cancel(WORK, "daily_20300111T134500Z")
    ids = work.events.order(:external_id).ids
    @google.requests.clear
    read_google

    assert_equal [ ids.first, "2030-01-10T14:00:00Z" ], work.events.sole.then { |event| [ event.id, event.content[:starts_at] ] }
    assert_equal 2, lists(WORK).size
    lists(WORK).each { |query| assert_nil query["timeMin"] }
    assert_equal "true", lists(WORK).last["singleEvents"]
  end

  test "only what changed goes to the devices" do
    read_google
    last = Change.maximum(:id)
    read_google(full: true)
    assert_equal last, Change.maximum(:id)
  end

  test "reads everything again once a day, which brings the days that got closer" do
    @google.add_series(WORK, "semanal", [ TODAY, TODAY + 180 ], "15:00", "16:00")
    read_google
    assert_equal 3, work.events.count

    travel 23.hours
    read_google
    assert_equal 3, work.events.count

    travel 2.hours
    read_google
    assert_equal 4, work.events.count
  end

  test "reads everything again when the token is no longer accepted, and keeps the ids" do
    read_google
    ids = Event.order(:id).ids
    @google.cancel(PERSONAL, "dentista")
    @google.put(PERSONAL, "outro", summary: "Outro", **times(TODAY, "12:00", "13:00"))
    @google.expire_tokens
    read_google

    assert_equal [ "Outro" ], personal.events.pluck(:title)
    assert_equal ids.last(2), work.events.order(:id).ids
  end

  test "keeps what already left the period, and ignores changes far from it" do
    @google.put(PERSONAL, "antigo", summary: "Antigo", **times(TODAY - 364, "10:00", "11:00"))
    read_google
    travel 3.days
    read_google(full: true)
    assert Event.exists?(title: "Antigo")

    @google.put(PERSONAL, "muito antigo", summary: "Muito antigo", **times(TODAY - 900, "10:00", "11:00"))
    @google.put(PERSONAL, "dentista", times(TODAY + 300, "10:00", "11:00"))
    read_google
    assert_equal [ "Antigo" ], personal.events.pluck(:title)
  end

  test "an empty, failed or incomplete answer deletes nothing" do
    read_google
    path = %r{#{Regexp.escape(URI.encode_uri_component(WORK))}/events}
    answers = {
      [ 200, { items: [], nextSyncToken: "sync-9" }.to_json ] => "empty", [ 200, "{}" ] => "failed", [ 200, "" ] => "failed", [ 200, "<html>" ] => "failed",
      [ 200, { items: [] }.to_json ] => "failed", [ 500, "" ] => "failed", [ 404, "{}" ] => "not_found", [ 429, "{}" ] => "rate_limited",
      [ 403, { error: { errors: [ { reason: "accessNotConfigured" } ] } }.to_json ] => "api_disabled"
    }
    answers.each do |answer, code|
      @google.fail(path, *answer)
      assert_equal code, assert_raises(Google::Error) { read_google(full: true) }.code
      assert_equal 2, work.events.count
    end

    @google.fail(/calendarList/, 200, { items: [] }.to_json)
    assert_equal "empty", assert_raises(Google::Error) { read_google(full: true) }.code
    assert_equal 2, Calendar.followed.count
  end

  test "stops halfway without changing anything" do
    read_google
    @google.put(PERSONAL, "novo", summary: "Novo", **times(TODAY, "12:00", "13:00"))
    @google.put(PERSONAL, "quebrado", summary: "Quebrado", start: { dateTime: "not a time" }, end: {})
    token = personal.sync_token

    assert_raises(Google::Error) { read_google }
    assert_equal [ [ "Dentista" ], token ], [ personal.events.pluck(:title), personal.sync_token ]
  end

  test "a problem with one calendar doesn't stop the other" do
    read_google
    @google.fail(%r{dona%40example.com/events}, 500)
    @google.cancel(WORK, "daily_20300111T134500Z")

    assert_raises(Google::Error) { read_google }
    assert_equal 1, work.events.count
  end

  test "days are dates in any time zone, with the end after the last one" do
    @google.put(PERSONAL, "viagem", summary: "Viagem", start: { date: "2030-02-15" }, end: { date: "2030-02-18" })
    [ "America/Sao_Paulo", "Pacific/Kiritimati", "Pacific/Pago_Pago" ].each do |zone|
      Time.use_zone(zone) { read_google(full: true) }
      event = Event.find_by!(title: "Viagem")
      assert event.all_day
      assert_equal [ "2030-02-15", "2030-02-18" ], event.content.values_at(:starts_at, :ends_at), zone
    end
  end

  test "times are the same moment whatever the time zone, also when the clocks change" do
    # In New York, daylight saving time starts on March 10th.
    { "2030-03-09T09:00:00-05:00" => "2030-03-09T14:00:00Z", "2030-03-11T09:00:00-04:00" => "2030-03-11T13:00:00Z" }.each_with_index do |(from, expected), i|
      zone = { timeZone: "America/New_York" }
      @google.put(PERSONAL, "ny#{i}", summary: "NY#{i}", start: { dateTime: from, **zone }, end: { dateTime: from.sub("T09", "T10"), **zone })
      read_google
      assert_equal expected, Event.find_by!(title: "NY#{i}").content[:starts_at]
    end
  end

  test "edits survive when the event disappears and returns" do
    read_google
    event = work.events.first
    event.edit.write(title: "Reunião do time")
    @google.cancel(WORK, event.external_id)
    read_google
    assert_not Event.exists?(event.id)

    @google.put(WORK, event.external_id, status: "confirmed")
    read_google
    assert_equal "Reunião do time", work.events.find_by!(external_id: event.external_id).edit.title
  end

  test "the job records how it went, and stops when the permission is gone" do
    ReadGoogleJob.perform_now
    assert_not Source.google.failing?

    @google.revoked = true
    ReadGoogleJob.perform_now
    assert_match(/revoked\z/, Source.google.error)
    assert_not GoogleAccount.current.connected?
    assert_equal 3, Event.count

    @google.requests.clear
    ReadGoogleJob.perform_now
    assert_empty @google.requests
    assert Source.google.failing?
  end

  test "a Google that can't be reached is only a failure" do
    read_google
    @google.stop
    assert_equal "unreachable", assert_raises(Google::Error) { read_google }.code
    assert GoogleAccount.current.connected?
  end

  private
    def lists(calendar) = @google.requests.select { |request| request[:path].end_with?("#{URI.encode_uri_component(calendar)}/events") }.pluck(:query)
end
