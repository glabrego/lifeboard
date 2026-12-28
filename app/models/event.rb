# An event as it is in Google. In a series, each day is an event.
#
# An event that takes the whole day has dates, not times. They are kept as
# midnight in UTC and only ever read as dates, so no time zone moves them. The
# end is the first day after it, as in Google.
class Event < ApplicationRecord
  include Synced

  belongs_to :calendar

  scope :for_devices, -> { all }

  def edit(external_id = "") = calendar.edits.find_or_initialize_by(series_id:, external_id:)

  # What Google knows, in the shape devices have.
  def content = { title:, location:, starts_at: moment(starts_at), ends_at: moment(ends_at) }

  def to_device = { id:, calendar_id:, external_id:, series_id:, all_day:, **content }

  private
    def moment(time) = all_day ? time.utc.to_date.iso8601 : time.utc.iso8601
end
