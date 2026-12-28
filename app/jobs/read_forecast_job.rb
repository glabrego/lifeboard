# Runs more often than the forecast is read, to notice a trip and to try again
# soon after a failure.
class ReadForecastJob < ApplicationJob
  limits_concurrency to: 1, key: "weather" if respond_to?(:limits_concurrency)

  def perform
    return unless Forecast.due?

    Forecast.read
    Source.weather.record_success
  rescue OpenMeteo::Error => error
    # Until it works again, devices show the last hours they have, and then the
    # weather line of the day.
    Source.weather.record_failure(error)
    logger.error "Forecast not read: #{error.message}"
  end
end
