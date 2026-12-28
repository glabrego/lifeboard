module Google
  # Brings the calendars he follows up to date.
  #
  # Most of the time it asks only for what changed. That can't be limited to a
  # period, and doesn't bring the days of a series that come closer as time
  # passes. So once a day, and when Google no longer accepts the token, it reads
  # the whole period again.
  class Reader
    PAST = 365.days
    FUTURE = 180.days
    IN_FULL_EVERY = 1.day

    def initialize(client = Client.new)
      @client = client
      @now = Time.current
    end

    # A problem with one calendar doesn't stop the others.
    def read
      read_list if Calendar.none? || Calendar.followed.any? { |calendar| late?(calendar) }
      errors = Calendar.followed.filter_map do |calendar|
        late?(calendar) ? read_all(calendar) : read_changes(calendar)
        nil
      rescue Error => error
        error
      end
      raise errors.first if errors.any?
    end

    private
      def read_list
        items = @client.calendars
        raise Error, "empty" if items.empty?

        Calendar.replace_list(items)
      end

      def late?(calendar) = calendar.sync_token.blank? || calendar.read_in_full_at.nil? || calendar.read_in_full_at <= @now - IN_FULL_EVERY

      def read_all(calendar)
        items, token = @client.events(calendar.external_id, timeMin: from.utc.iso8601, timeMax: to.utc.iso8601)
        raise Error, "failed" if token.blank?

        # What ended before this period stays, as history. There is a day to spare
        # because Google finds the edges of a date in the time zone of the calendar.
        expected = calendar.events.where("ends_at > ?", from + 1.day)
        # More likely a problem than a year and a half without a single event.
        raise Error, "empty" if items.empty? && expected.exists?

        save(calendar, items, token, read_in_full_at: @now) { |kept| expected.where.not(id: kept).each(&:destroy!) }
      end

      def read_changes(calendar)
        items, token = @client.events(calendar.external_id, syncToken: calendar.sync_token)
        raise Error, "failed" if token.blank?

        save(calendar, items, token)
      rescue Error => error
        raise unless error.code == "gone"

        read_all(calendar)
      end

      # All or nothing: the token is only right with the events that came with it.
      def save(calendar, items, token, **attributes)
        calendar.transaction do
          events = calendar.events.index_by(&:external_id)
          kept = items.map { |item| Item.new(item) }.filter_map { |item| save_item(item, events[item.id] || calendar.events.new(external_id: item.id)) }
          yield kept if block_given?
          calendar.keep_place(token, **attributes)
        end
      end

      def save_item(item, event)
        event.assign_attributes(item.attributes) unless item.cancelled?
        # Changes also come from years ago, and from years ahead.
        if item.cancelled? || event.starts_at >= to
          event.destroy! if event.persisted?
        elsif event.persisted? || event.ends_at > from
          event.save!
          event.id
        end
      end

      def from = @now - PAST
      def to = @now + FUTURE
  end
end
