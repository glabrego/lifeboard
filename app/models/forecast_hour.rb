class ForecastHour < ApplicationRecord
  belongs_to :city

  # The code is one of the WMO's, such as 95 for a thunderstorm.
  def to_device = { starts_at: starts_at.iso8601, temperature: temperature_c, chance: rain_chance, mm: rain_mm, code: weather_code }
end
