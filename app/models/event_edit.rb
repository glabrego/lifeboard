# What he writes about an event, kept only in Lifeboard. Without an external_id
# it is about the whole series. The front end puts it over what comes from
# Google: see web/src/lib/events.ts.
class EventEdit < ApplicationRecord
  include Synced

  belongs_to :calendar

  normalizes :title, :location, :note, with: ->(text) { text.strip.presence }

  scope :for_devices, -> { all }

  # Without anything written, there is nothing to keep.
  def write(attributes)
    assign_attributes(attributes)
    return save! if [ title, location, note ].any?

    destroy! if persisted?
  end

  def to_device = { id:, calendar_id:, series_id:, external_id: external_id.presence, title:, location:, note: }
end
