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
    remaining = log_entries.to_a
    matches = {}.compare_by_identity
    [ %i[ time text ], %i[ time ], %i[ text ] ].each do |keys|
      contents.each do |content|
        next if matches[content] || content.values_at(*keys).any?(&:blank?)

        index = remaining.index { |entry| keys.all? { |key| entry[key] == content[key] } }
        matches[content] = remaining.delete_at(index) if index
      end
    end

    remaining.each(&:destroy!)
    contents.each.with_index(1) do |content, position|
      (matches[content] || log_entries.new).replace(position:, **content)
    end
    log_entries.reset
  end

  def to_device = { id:, date: date.iso8601, weather: }
end
