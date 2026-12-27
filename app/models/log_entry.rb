# A line of the daily log. The text is what was written, with its Markdown.
# The front end decides how to show it.
class LogEntry < ApplicationRecord
  include Synced

  belongs_to :day
  has_many :tags, class_name: "LogEntryTag", dependent: :delete_all, inverse_of: :log_entry
  has_many :cards, -> { order(:position) }, class_name: "LogCard", dependent: :destroy, inverse_of: :log_entry

  MEASURES = %i[ workout fill_up reading ].freeze
  MEASURES.each { |name| has_one name, dependent: :destroy, inverse_of: :log_entry }

  scope :for_devices, -> { includes(:tags, *MEASURES, cards: { card_images: :image }) }

  def replace(tags:, cards:, measures: {}, **attributes)
    update!(attributes)
    changed = [ replace_tags(tags), replace_cards(cards), *MEASURES.map { |name| replace_measure(name, measures[name]) } ]
    # All of these are sent with their entry.
    Change.record(self) if changed.any?
  end

  def to_device
    {
      id:, day_id:, position:, time:, text:, tags: tags.map(&:name).sort, cards: cards.map(&:to_device),
      **MEASURES.index_with { |name| public_send(name)&.to_device }
    }
  end

  private
    def replace_tags(names)
      return if tags.map(&:name).sort == names.sort

      tags.delete_all
      names.each { |name| tags.create!(name:) }
    end

    def replace_measure(name, content)
      current = public_send(name)
      return if current&.content == content

      current&.destroy!
      public_send("create_#{name}!", content) if content
      true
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
