module Vault
  # When a routine is due again, as the Tasks plugin for Obsidian calculates it.
  # Knows only the rules below. A date is never guessed for any other.
  class Recurrence
    DAY = /(?:#{Date::DAYNAMES.join("|")})/
    RULE = /\Aevery
      (?:[ ](?<count>[1-9]\d?))?
      [ ](?:(?<unit>day)s? | (?<unit>week)s?(?:[ ]on[ ](?<weekdays>#{DAY}(?:,[ ]?#{DAY})*))? |
        (?<unit>month)s?(?:[ ]on[ ]the[ ](?<day>[1-9]|[12]\d|3[01])(?:st|nd|rd|th))?)
      (?<when_done>[ ]when[ ]done)?\z/x

    def initialize(rule)
      @rule = RULE.match(rule.to_s)
    end

    # Nothing when the rule isn't known. "When done" counts from the day it was
    # done, and the others from the day it was due, even if that was long ago.
    def next_date(due_on:, done_on:)
      return unless @rule

      from = @rule[:when_done] ? done_on : due_on
      if @rule[:weekdays] then on_weekdays(from)
      elsif @rule[:day] then on_day_of_month(from)
      else
        # In months without that day, it is the last one: 31/01 goes to 28/02.
        { "day" => from + count, "week" => from + (7 * count), "month" => from >> count }[unit]
      end
    end

    private
      def count = (@rule[:count] || 1).to_i
      def unit = @rule.named_captures["unit"]

      # Every two weeks means the ones an even number of weeks away, from Monday.
      def on_weekdays(from)
        weekdays = @rule[:weekdays].scan(DAY)
        monday = from.beginning_of_week
        (from + 1..from + (7 * count) + 7).find do |date|
          weekdays.include?(Date::DAYNAMES[date.wday]) && ((date - monday).to_i / 7 % count).zero?
        end
      end

      # Months without that day are skipped.
      def on_day_of_month(from)
        day = @rule[:day].to_i
        months = (0..48).lazy.map { |step| from.beginning_of_month >> (step * count) }
        months.select { |month| Date.valid_date?(month.year, month.month, day) }.map { |month| month + day - 1 }.find { |date| date > from }
      end
  end
end
