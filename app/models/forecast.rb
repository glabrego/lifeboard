# The weather for the next hours in the city where he is, which is the last one in
# the weather line of his daily notes. See docs/decisions/0022-weather-forecast.md
class Forecast
  # "Vila Inventada → Outra Vila, Brasil 20°C-30°C ☀️"
  PLACE = /\A(.+?), (.+?) -?\d+°C/
  FRESH = 55.minutes

  class << self
    def due? = place.present? && !(city && Source.weather.read_at&.after?(FRESH.ago))

    def read(client = OpenMeteo.new)
      name, country = place
      found = City.find_by(name:, country:) || City.create!(name:, country:, **client.find(name, country))
      hours = client.hours(found.latitude, found.longitude)
      ForecastHour.transaction do
        ForecastHour.delete_all
        ForecastHour.insert_all!(hours.map { |hour| { city_id: found.id, **hour } })
      end
    end

    # Nothing for a city he has already left.
    def to_device
      city&.then { |city| { city: city.name, read_at: Source.weather.read_at&.iso8601, hours: city.forecast_hours.map(&:to_device) } }
    end

    private
      def place
        line = Day.where(date: ..Date.current).where.not(weather: nil).order(:date).last&.weather
        line.to_s.split("→").last.to_s.strip.match(PLACE)&.captures
      end

      # The one the current forecast is for, if he is still there.
      def city
        name, country = place
        City.joins(:forecast_hours).find_by(name:, country:) if name
      end
  end
end
