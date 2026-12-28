module Google
  # An event as it comes from the API.
  class Item
    def initialize(item)
      @item = item
    end

    def id = @item.fetch("id")
    def cancelled? = @item["status"] == "cancelled"

    # A calendar that only shares when he is busy doesn't say which series an
    # event is from, but every day of it has the same iCalUID.
    def attributes
      {
        series_id: @item["iCalUID"] || @item["recurringEventId"] || id, title: @item["summary"].presence, location: @item["location"].presence,
        starts_at: time("start"), ends_at: time("end"), all_day: @item.fetch("start").key?("date")
      }
    rescue KeyError, ArgumentError
      raise Error, "failed"
    end

    private
      # Dates are kept as midnight in UTC: see Event.
      def time(side)
        at = @item.fetch(side)
        at["date"] ? Time.iso8601("#{at["date"]}T00:00:00Z") : Time.iso8601(at.fetch("dateTime"))
      end
  end
end
