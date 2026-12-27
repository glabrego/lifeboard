# A line of the daily log. The text is what was written, with its Markdown.
# The front end decides how to show it.
class LogEntry < ApplicationRecord
  include Synced

  belongs_to :day
  has_many :tags, class_name: "LogEntryTag", dependent: :delete_all, inverse_of: :log_entry
  has_many :cards, -> { order(:position) }, class_name: "LogCard", dependent: :destroy, inverse_of: :log_entry

  scope :for_devices, -> { includes(:tags, cards: { card_images: :image }) }

  def replace(tags:, cards:, **attributes)
    update!(attributes)
    changed = replace_tags(tags)
    changed = replace_cards(cards) || changed
    # Tags and cards are sent with their entry.
    Change.record(self) if changed
  end

  def to_device
    { id:, day_id:, position:, time:, text:, tags: tags.map(&:name).sort, cards: cards.map(&:to_device) }
  end

  private
    def replace_tags(names)
      return if tags.map(&:name).sort == names.sort

      tags.delete_all
      names.each { |name| tags.create!(name:) }
    end

    def replace_cards(contents)
      return if cards.map(&:content) == contents

      cards.destroy_all
      contents.each.with_index(1) do |content, position|
        card = cards.create!(position:, **content.except(:images))
        content[:images].each { |image| card.card_images.create!(image) }
      end
    end
end
