require "test_helper"
require_relative "../support/fake_weather"

class ForecastTest < ActiveSupport::TestCase
  setup do
    @weather = FakeWeather.new.tap(&:listen)
    @before = Rails.configuration.x.weather.dup
    Rails.configuration.x.weather.places_url = "#{@weather.url}/v1/search"
    Rails.configuration.x.weather.forecast_url = "#{@weather.url}/v1/forecast"
    travel_to Time.zone.local(2030, 1, 10, 9, 20)
  end

  teardown do
    Rails.configuration.x.weather = @before
    @weather.stop
  end

  test "reads the next hours of the last city in the weather line" do
    day "2030-01-09", "Longe Daqui, Brasil 11°C-18°C 🌦️"
    day "2030-01-10", "Longe Daqui → Vila Inventada, Brasil 20°C-30°C ☀️"
    day "2030-01-11", "Amanhã, Brasil 20°C-30°C ☀️"
    ReadForecastJob.perform_now

    forecast = Forecast.to_device
    assert_equal [ "Vila Inventada", "2030-01-10T09:20:00-03:00", 48 ], [ forecast[:city], forecast[:read_at], forecast[:hours].size ]
    assert_equal({ starts_at: "2030-01-10T09:00:00-03:00", temperature: 21.6, chance: 10, mm: 0.0, code: 1 }, forecast[:hours].first)
    assert_equal({ "latitude" => "-20.25", "longitude" => "-45.75" }, @weather.requests.last.last.slice("latitude", "longitude"))
  end

  test "looks a city up once, and reads the forecast every hour" do
    day "2030-01-10", "Vila Inventada, Brasil 20°C-30°C ☀️"
    2.times { ReadForecastJob.perform_now }
    assert_equal %w[ /v1/search /v1/forecast ], @weather.requests.map(&:first)

    travel 1.hour
    ReadForecastJob.perform_now
    assert_equal %w[ /v1/search /v1/forecast /v1/forecast ], @weather.requests.map(&:first)
    assert_equal [ 48, "2030-01-10T10:00:00-03:00" ], [ ForecastHour.count, Forecast.to_device[:hours].first[:starts_at] ]
  end

  test "keeps the last forecast through a failure, but not after he leaves" do
    day "2030-01-10", "Vila Inventada, Brasil 20°C-30°C ☀️"
    ReadForecastJob.perform_now
    @weather.status = 503
    travel 1.hour
    ReadForecastJob.perform_now
    assert Source.weather.failing?
    assert_equal "2030-01-10T09:20:00-03:00", Forecast.to_device[:read_at]

    Day.sole.update!(weather: "Cidade Desconhecida, Brasil 20°C-30°C ☀️")
    @weather.status = 200
    ReadForecastJob.perform_now
    assert_nil Forecast.to_device
    assert_equal "OpenMeteo::Error: city not found", Source.weather.error
  end

  test "does nothing without a place" do
    day "2030-01-10", "20°C ☀️"
    ReadForecastJob.perform_now
    assert_empty @weather.requests
    assert_nil Forecast.to_device
  end

  test "a server that is gone is only a failure" do
    day "2030-01-10", "Vila Inventada, Brasil 20°C-30°C ☀️"
    @weather.stop
    ReadForecastJob.perform_now
    assert_equal "OpenMeteo::Error: unreachable", Source.weather.error
  end

  private
    def day(date, weather)
      Day.create!(date:, weather:, note: Note.create!(path: "Journal/#{date}.md", digest: date))
    end
end
