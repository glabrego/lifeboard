require "active_support/all"
require "digest"
require "puma"
require "puma/server"
require "rack"

# A made-up Google, with OAuth and the parts of the Calendar API that Lifeboard
# uses. Rails tests run it in the same process. The browser tests, and anyone
# who wants to try the screens, run this file:
#
#   bundle exec ruby test/support/fake_google.rb 3600
#   LIFEBOARD_GOOGLE_URL=http://127.0.0.1:3600 bin/rails server
class FakeGoogle
  CLIENT = { "client_id" => "made-up-client", "client_secret" => "made-up-secret" }.freeze
  SCOPES = "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly"
  ZONE = ActiveSupport::TimeZone["America/Sao_Paulo"]
  BUSY_FIELDS = %w[ kind etag id status htmlLink updated start end visibility iCalUID ].freeze

  attr_reader :requests, :calendars
  attr_accessor :scopes, :page_size, :gives_refresh_token, :revoked

  def self.start(port = 0)
    new.tap { |google| google.listen(port) }
  end

  def initialize
    @lock = Monitor.new
    @requests, @calendars, @items, @codes, @failures = [], {}, Hash.new { |all, id| all[id] = {} }, {}, {}
    @revision, @expired = 0, 0
    @scopes, @page_size, @gives_refresh_token = SCOPES, 250, true
  end

  def listen(port)
    @server = Puma::Server.new(self, nil, min_threads: 1, max_threads: 4, log_writer: Puma::LogWriter.null)
    @port = @server.add_tcp_listener("127.0.0.1", port).addr[1]
    @thread = @server.run
  end

  def url = "http://127.0.0.1:#{@port}"
  def stop = @server.stop(true)
  def wait = @thread.join

  def add_calendar(id, **fields) = @calendars[id] = { "id" => id, "summary" => id, "accessRole" => "owner", **fields.stringify_keys }

  # Adds an event or changes some of its fields.
  def put(calendar, id, fields)
    @lock.synchronize do
      default = { "kind" => "calendar#event", "id" => id, "status" => "confirmed", "iCalUID" => "#{id}@example.com", "organizer" => { "self" => true }, "eventType" => "default" }
      item = (@items[calendar][id] || default).merge(fields.deep_stringify_keys).compact
      @items[calendar][id] = item.merge("etag" => "\"#{@revision += 1}\"", "revision" => @revision)
    end
  end

  def cancel(calendar, id) = put(calendar, id, status: "cancelled")
  def item(calendar, id) = @items[calendar][id]
  def forget(calendar) = @items.delete(calendar)
  def expire_tokens = @expired = @revision

  # Answers this way to addresses that match, until told otherwise.
  def fail(path, status, body = "") = @failures[path] = [ status, body ]
  def recover = @failures.clear

  # Days of the same series, as Google names them.
  def add_series(calendar, id, days, from, to, **fields)
    put(calendar, id, recurrence: [ "RRULE:FREQ=DAILY" ], **times(days.first, from, to), **fields)
    days.each do |day|
      times = times(day, from, to)
      put(calendar, "#{id}_#{Time.iso8601(times[:start][:dateTime]).utc.strftime("%Y%m%dT%H%M%SZ")}",
        iCalUID: "#{id}@example.com", recurringEventId: id, **times, **fields)
    end
  end

  def times(day, from, to)
    { start: from, end: to }.transform_values { |time| { dateTime: ZONE.parse("#{day} #{time}").iso8601, timeZone: ZONE.tzinfo.name } }
  end

  def call(env)
    request = Rack::Request.new(env)
    body = request.body&.read.to_s
    @lock.synchronize do
      @requests << { method: request.request_method, path: request.path, query: Rack::Utils.parse_query(request.query_string), body:, if_match: env["HTTP_IF_MATCH"] }
      failure = @failures.find { |path, _| request.path.match?(path) }
      failure ? [ failure[1][0], { "content-type" => "application/json" }, [ failure[1][1] ] ] : answer(request, body, env)
    end
  end

  private
    def json(content, status = 200) = [ status, { "content-type" => "application/json" }, [ content.to_json ] ]
    def problem(status, reason) = json({ error: { code: status, message: "Made up", errors: [ { reason: } ] } }, status)

    def answer(request, body, env)
      path = request.path.split("/").map { |part| URI.decode_uri_component(part) }.drop(1)
      case [ request.request_method, *path ]
      in [ "GET", "o", "oauth2", "v2", "auth" ] then consent(request.params)
      in [ "POST", "token" ] then token(Rack::Utils.parse_query(body))
      in [ "POST", "revoke" ] then json({})
      in [ method, "calendar", "v3", *rest ]
        return problem(401, "authError") if @revoked || !env["HTTP_AUTHORIZATION"].to_s.start_with?("Bearer made-up-access")

        calendar_api(method, rest, request.params, body, env["HTTP_IF_MATCH"])
      else problem(404, "notFound")
      end
    end

    def consent(params)
      code = "made-up-code-#{@codes.size + 1}"
      @codes[code] = params
      # Here nothing does the part of Tailscale, which has the HTTPS.
      back = params["redirect_uri"].sub("https://localhost", "http://localhost")
      links = { "Permitir" => { code: }, "Recusar" => { error: "access_denied" } }.map do |name, answer|
        "<p><a href=\"#{ERB::Util.h("#{back}?#{answer.merge(state: params["state"]).to_query}")}\">#{name}</a></p>"
      end
      [ 200, { "content-type" => "text/html; charset=utf-8" }, [ "<!doctype html><title>Google inventado</title><h1>Google inventado</h1>#{links.join}" ] ]
    end

    def token(params)
      return json({ error: "invalid_client" }, 401) unless params.slice(*CLIENT.keys) == CLIENT

      if params["grant_type"] == "refresh_token"
        return json({ error: "invalid_grant" }, 400) if @revoked || params["refresh_token"] != "made-up-refresh"
        return json({ access_token: "made-up-access", expires_in: 3599, scope: @scopes })
      end

      asked = @codes.delete(params["code"])
      challenge = Digest::SHA256.base64digest(params["code_verifier"].to_s).tr("+/", "-_").delete("=")
      return json({ error: "invalid_grant" }, 400) unless asked && asked["code_challenge"] == challenge && asked["redirect_uri"] == params["redirect_uri"]

      @revoked = false
      json({ access_token: "made-up-access", expires_in: 3599, scope: @scopes, refresh_token: ("made-up-refresh" if @gives_refresh_token) }.compact)
    end

    def calendar_api(method, path, params, body, if_match)
      case [ method, *path ]
      in [ "GET", "users", "me", "calendarList" ] then json({ items: @calendars.values })
      in [ "GET", "users", "me", "calendarList", id ] then @calendars[id] ? json(@calendars[id]) : problem(404, "notFound")
      in [ "GET", "calendars", id, "events" ] then @calendars[id] ? list(id, params) : problem(404, "notFound")
      in [ "GET", "calendars", id, "events", event ] then @items[id][event] ? json(shown(id, @items[id][event])) : problem(404, "notFound")
      in [ "PATCH", "calendars", id, "events", event ] then change(id, event, JSON.parse(body), if_match)
      else problem(404, "notFound")
      end
    end

    def shown(calendar, item)
      item = item.except("revision")
      @calendars[calendar]["accessRole"] == "freeBusyReader" ? item.slice(*BUSY_FIELDS).merge("visibility" => "private") : item
    end

    def list(calendar, params)
      return problem(400, "badRequest") if params["singleEvents"] != "true" || (params["syncToken"] && (params["timeMin"] || params["timeMax"]))

      since = params["syncToken"]&.delete_prefix("sync-")&.to_i
      return problem(410, "fullSyncRequired") if since && since < @expired

      items = @items[calendar].values.reject { |item| item["recurrence"] }
      items = since ? items.select { |item| item["revision"] > since } : items.select { |item| item["status"] != "cancelled" && within?(item, params) }
      start = params["pageToken"].to_i
      page = items[start, @page_size].to_a.map { |item| item["status"] == "cancelled" ? item.slice("kind", "etag", "id", "status") : shown(calendar, item) }
      left = start + @page_size < items.size
      json({ kind: "calendar#events", items: page, **(left ? { nextPageToken: (start + @page_size).to_s } : { nextSyncToken: "sync-#{@revision}" }) })
    end

    def within?(item, params)
      starts, ends = %w[ start end ].map { |side| item[side]["date"] ? ZONE.parse(item[side]["date"]) : Time.iso8601(item[side]["dateTime"]) }
      ends > Time.iso8601(params["timeMin"]) && starts < Time.iso8601(params["timeMax"])
    end

    def change(calendar, id, fields, if_match)
      item = @items[calendar][id]
      return problem(404, "notFound") unless item
      return problem(403, "forbidden") if @calendars[calendar]["accessRole"] != "owner"
      return problem(412, "conditionNotMet") if if_match && if_match != item["etag"]

      put(calendar, id, fields)
      # Days with a title or place of their own keep it.
      @items[calendar].values.select { |day| day["recurringEventId"] == id }.each do |day|
        put(calendar, day["id"], fields.select { |name, _| day[name] == item[name] })
      end
      json(shown(calendar, @items[calendar][id]))
    end
end

# A plausible life around today, which is always a working day.
class FakeGoogle::Example
  PERSONAL, WORK = "dona@example.com", "dona@trabalho.example.com"
  EVERY_DAY = [ [ "abertura", "09:30", "09:45" ], [ "daily", "10:45", "11:15" ] ].freeze
  SOME_DAYS = [ [ "planejamento", "11:00", "12:00" ], [ "conversa", "14:00", "14:30" ], [ "revisao", "14:15", "15:00" ], [ "produto", "16:00", "17:00" ], [ "duplas", "17:00", "17:30" ] ].freeze

  def self.fill(google, today = FakeGoogle::ZONE.today)
    google.add_calendar(PERSONAL, primary: true)
    google.add_calendar(WORK, accessRole: "freeBusyReader")
    google.add_calendar("feriados@example.com", summary: "Feriados inventados", accessRole: "reader")

    days = ((today - 60)..(today + 60)).select { |day| day == today || day.on_weekday? }
    EVERY_DAY.each { |id, from, to| google.add_series(WORK, id, days, from, to) }
    SOME_DAYS.each_with_index { |(id, from, to), i| google.add_series(WORK, id, days.select { |day| day == today || (day.yday + i) % 3 != 0 }, from, to) }

    google.add_series(PERSONAL, "natacao", ((today - 63)..(today + 63)).step(7).to_a, "19:00", "20:00", summary: "Natação", location: "Clube da Vila Inventada")
    google.put(PERSONAL, "dentista", summary: "Dentista", location: "Rua dos Exemplos, 123, sala 4", **google.times(today, "08:00", "08:40"), attendees: [ { email: PERSONAL, self: true }, { email: "fulano@example.com" } ])
    google.put(PERSONAL, "viagem", summary: "Visita da Beltrana", start: { date: (today - 1).iso8601 }, end: { date: (today + 2).iso8601 })
    google.put(PERSONAL, "jantar", summary: "Jantar na casa de Fulano com o pessoal da faculdade inventada", organizer: { email: "fulano@example.com" }, **google.times(today + 1, "20:00", "23:00"))
    google.put(PERSONAL, "hotel", summary: "Hospedagem no Hotel de Papel", eventType: "fromGmail", start: { date: (today + 4).iso8601 }, end: { date: (today + 6).iso8601 })
  end
end

if $PROGRAM_NAME == __FILE__
  google = FakeGoogle.new
  FakeGoogle::Example.fill(google)
  google.listen(Integer(ARGV.fetch(0, 3600)))
  google.wait
end
