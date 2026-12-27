class Coffee < ApplicationRecord
  include Synced

  belongs_to :note
  has_many :brews, -> { order(:position) }, dependent: :destroy, inverse_of: :coffee

  scope :for_devices, -> { includes(:note) }

  def to_device
    { id:, name:, roaster:, package:, details: details.to_a, problems: note.problems, note_url: note.obsidian_url }
  end
end
