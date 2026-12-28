require "net/http"

# The parts of Open-Meteo that Lifeboard uses. It needs no account, and only the
# place is sent to it.
class OpenMeteo
  class Error < StandardError; end

  TIMEOUTS = { open_timeout: 5, read_timeout: 10 }.freeze
  UNREACHABLE = [ SystemCallError, SocketError, IOError, Timeout::Error, OpenSSL::SSL::SSLError, Net::ProtocolError, Net::HTTPBadResponse ].freeze
  FIELDS = { temperature_2m: :temperature_c, precipitation_probability: :rain_chance, precipitation: :rain_mm, weather_code: :weather_code }.freeze
  HOURS = 48

  # Many cities share a name, so a similar one or one in another country isn't
  # good enough.
  def find(name, country)
    results = get(Rails.configuration.x.weather.places_url, name:, count: 10, language: "pt")["results"].to_a
    result = results.find { |place| same?(place["name"], name) && same?(place["country"], country) }
    raise Error, "city not found" unless result

    { latitude: result.fetch("latitude"), longitude: result.fetch("longitude") }
  end

  # From the current hour on.
  def hours(latitude, longitude)
    hourly = get(Rails.configuration.x.weather.forecast_url, latitude:, longitude:, hourly: FIELDS.keys.join(","),
      forecast_hours: HOURS, timeformat: "unixtime")["hourly"].to_h
    rows = hourly["time"].to_a.zip(*FIELDS.keys.map { |field| hourly[field.to_s].to_a }).select(&:all?)
    raise Error, "no hours" if rows.empty?

    rows.map { |time, *values| { starts_at: Time.zone.at(time), **FIELDS.values.zip(values).to_h } }
  end

  private
    def same?(one, other) = [ one, other ].map { |name| I18n.transliterate(name.to_s).downcase }.uniq.one?

    def get(url, **query)
      uri = URI(url)
      uri.query = query.to_query
      response = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https", **TIMEOUTS) { |http| http.get(uri.request_uri) }
      raise Error, "answered #{response.code}" unless response.is_a?(Net::HTTPSuccess)

      JSON.parse(response.body)
    rescue *UNREACHABLE, JSON::ParserError
      raise Error, "unreachable"
    end
end
