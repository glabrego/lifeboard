# A conversation with the assistant about one subject.
class Channel < ApplicationRecord
  include Synced

  has_many :messages, dependent: :destroy

  validates :key, format: { with: /\A[a-z0-9-]+\z/ }
  validates :name, presence: true

  scope :for_devices, -> { all }

  def self.add(key, name)
    find_or_initialize_by(key:).tap { |channel| channel.update!(name:, position: channel.position || maximum(:position).to_i + 1) }
  end

  def to_device = { id:, name:, position:, read_at: read_at&.iso8601(3), working: }
end
