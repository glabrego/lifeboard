# What comes under an entry: a place, a route or photos.
class LogCard < ApplicationRecord
  KINDS = %w[ place route photo ].freeze

  belongs_to :log_entry
  has_many :card_images, -> { order(:position, :id) }, class_name: "LogCardImage", dependent: :delete_all, inverse_of: :log_card

  validates :kind, inclusion: { in: KINDS }

  # The same shape in which the note is read, to tell whether it changed.
  def content
    { **fields, images: card_images.map { |card_image| { image: card_image.image, position: card_image.position, theme: card_image.theme } } }
  end

  def to_device = { **fields, images: card_images.map(&:to_device) }

  private
    def fields = { kind:, title:, subtitle:, url:, note:, collapsed: }
end
