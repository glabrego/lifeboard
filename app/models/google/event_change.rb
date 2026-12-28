module Google
  # Changes an event of his in Google, only if it is still as the device showed
  # it. What changed there in the meantime is brought here instead.
  class EventChange
    READ_ONLY = %w[ reader freeBusyReader none ].freeze

    def initialize(event, client = Client.new)
      @event = event
      @calendar = event.calendar
      @client = client
    end

    # What the form needs to know and only Google does: why the event can't be
    # changed, if so, and whether somebody is told about it.
    def conditions
      refresh
      { locked: locked, repeats: series_id.present?, guests: @item["attendees"].to_a.any? { |guest| !guest["self"] && !guest["resource"] } }
    end

    def apply(changes, shown:, series: false)
      refresh
      raise Error, "changed" if @event.content != shown
      raise Error, locked if locked

      fields = fields(changes)
      if series && series_id
        raise Error, "times_of_series" if fields.key?(:start) || fields.key?(:end)

        change_series(fields)
      else
        patch(@item, fields)
      end
      refresh
    end

    private
      # The event as it is now, here and in Google.
      def refresh
        @item = @client.event(@calendar.external_id, @event.external_id)
        if @item["status"] == "cancelled"
          @event.destroy!
          raise Error, "deleted"
        end
        @event.update!(Item.new(@item).attributes)
      rescue Error => error
        raise error.code.in?(%w[ not_found gone ]) ? Error.new("deleted") : error
      end

      def series_id = @item["recurringEventId"]

      def patch(item, fields)
        @client.patch_event(@calendar.external_id, item, fields)
      rescue Error => error
        refresh if error.code == "changed"
        raise
      end

      # A day that already had its own title or place would keep it.
      def change_series(fields)
        series = @client.event(@calendar.external_id, series_id)
        own = fields.select { |name, _| @item[name.to_s] != series[name.to_s] }
        patch(series, fields)
        return if own.empty?

        refresh
        patch(@item, own)
      end

      def locked
        role = (@list_entry ||= @client.calendar(@calendar.external_id))["accessRole"]
        if role.in?(READ_ONLY) then "read_only"
        elsif @item["eventType"] == "fromGmail" then "from_gmail"
        elsif @item.fetch("eventType", "default") != "default" then "special"
        elsif @item["locked"] || !(@item.dig("organizer", "self") || @item["guestsCanModify"]) then "other_organizer"
        end
      end

      def fields(changes)
        fields = {}
        fields[:summary] = changes[:title].to_s.strip if changes.key?(:title)
        fields[:location] = changes[:location].to_s.strip if changes.key?(:location)
        starts_at, ends_at = moment(changes[:starts_at]) || @event.starts_at, moment(changes[:ends_at]) || @event.ends_at
        raise Error, "invalid_times" unless @event.all_day ? ends_at > starts_at : ends_at >= starts_at

        fields[:start] = side("start", starts_at) if starts_at != @event.starts_at
        fields[:end] = side("end", ends_at) if ends_at != @event.ends_at
        fields
      end

      def moment(text)
        return if text.blank?

        @event.all_day ? Date.iso8601(text).in_time_zone("UTC") : Time.iso8601(text)
      rescue ArgumentError
        raise Error, "invalid_times"
      end

      # The time zone in which the event was created stays with it.
      def side(name, time)
        return { date: time.utc.to_date.iso8601 } if @event.all_day

        { dateTime: time.utc.iso8601, timeZone: @item.dig(name, "timeZone") }.compact
      end
  end
end
