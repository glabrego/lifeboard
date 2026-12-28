require "active_support/all"
require "puma"
require "puma/server"
require "rack"

# A made-up Open-Meteo that knows one city. Rails tests run it in the same
# process. The browser tests, and anyone who wants to try the screens, run this
# file:
#
#   bundle exec ruby test/support/fake_weather.rb 3700
#   LIFEBOARD_WEATHER_URL=http://127.0.0.1:3700 bin/rails server
class FakeWeather
  PLACES = [
    { name: "Vila Inventada", country: "Portugal", latitude: 1.5, longitude: 2.5 },
    { name: "Bairro Vila Inventada", country: "Brasil", latitude: 3.5, longitude: 4.5 },
    { name: "Vila Inventada", country: "Brasil", latitude: -20.25, longitude: -45.75 }
  ].freeze

  attr_reader :requests
  attr_accessor :status

  def initialize
    @requests, @status = [], 200
  end

  def listen(port = 0)
    @server = Puma::Server.new(self, nil, min_threads: 1, max_threads: 2, log_writer: Puma::LogWriter.null)
    @port = @server.add_tcp_listener("127.0.0.1", port).addr[1]
    @thread = @server.run
  end

  def url = "http://127.0.0.1:#{@port}"
  def stop = @server.stop(true)
  def wait = @thread.join

  def call(env)
    request = Rack::Request.new(env)
    @requests << [ request.path, request.params ]
    answer = request.path == "/v1/search" ? places(request.params) : forecast(request.params)
    [ @status, { "content-type" => "application/json" }, [ answer.to_json ] ]
  end

  private
    # Without "results" when nothing is found, as the real one.
    def places(params)
      found = PLACES.select { |place| place[:name].include?(params["name"]) }
      found.any? ? { results: found } : {}
    end

    # Rain from the fourth to the seventh hour, stronger in the fifth.
    def forecast(params)
      first = Time.current.beginning_of_hour
      hours = params["forecast_hours"].to_i.times.to_a
      rain = ->(hour) { (3..6).cover?(hour) }
      { hourly: {
        time: hours.map { |hour| (first + hour.hours).to_i },
        temperature_2m: hours.map { |hour| 21.6 - hour * 0.1 },
        precipitation_probability: hours.map { |hour| rain[hour] ? 80 : 10 },
        precipitation: hours.map { |hour| rain[hour] ? (hour == 4 ? 3.2 : 0.4) : 0.0 },
        weather_code: hours.map { |hour| rain[hour] ? 61 : 1 }
      } }
    end
end

if $PROGRAM_NAME == __FILE__
  weather = FakeWeather.new
  weather.listen(Integer(ARGV.fetch(0, 3700)))
  weather.wait
end
