# What comes under an entry: a place, a route, photos or a review.
class LogCard < ApplicationRecord
  KINDS = %w[ place route photo review ].freeze
  # From worst to best, in the order of the list in the note.
  RATINGS = %w[ disliked decent liked loved ].freeze

  belongs_to :log_entry
  has_many :card_images, -> { order(:position, :id) }, class_name: "LogCardImage", dependent: :delete_all, inverse_of: :log_card

  validates :kind, inclusion: { in: KINDS }
  validates :rating, inclusion: { in: RATINGS }, allow_nil: true

  # The same shape in which the note is read, to tell whether it changed.
  def content
    { **fields, images: card_images.map { |card_image| { image: card_image.image, position: card_image.position, theme: card_image.theme } } }
  end

  def to_device = { **fields, images: card_images.map(&:to_device) }

  private
    def fields = { kind:, title:, subtitle:, url:, note:, collapsed:, about:, rating: }
end
