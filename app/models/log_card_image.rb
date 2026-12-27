# An image of a card. A map has two in the same position: one for the light
# theme and one for the dark. Without a theme, the image is used in both.
class LogCardImage < ApplicationRecord
  belongs_to :log_card
  belongs_to :image

  def to_device = { digest: image.digest, width: image.width, height: image.height, position:, theme: }
end
