# A day of the daily log.
class Day < ApplicationRecord
  include Synced

  belongs_to :note
  has_many :log_entries, -> { order(:position) }, dependent: :destroy, inverse_of: :day

  scope :for_devices, -> { all }

  # Makes the entries match the ones read from the note. An entry keeps its
  # identity when only its text, only its time or only its place changes, so
  # other records can refer to it.
  def replace_entries(contents)
    matches, removed = Pairing.match(log_entries, contents, %i[ time text ], %i[ time ], %i[ text ])
    removed.each(&:destroy!)
    contents.each.with_index(1) do |content, position|
      (matches[content] || log_entries.new).replace(position:, **content)
    end
    log_entries.reset
  end

  def to_device = { id:, date: date.iso8601, weather:, day_off: }
end
