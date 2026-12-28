# Something the assistant does when a message starts with "/" and this name. The list
# is the assistant's. See docs/decisions/0025-command-autocomplete.md
class Command < ApplicationRecord
  include Synced

  KINDS = %w[ command skill ].freeze
  # The assistant reads the name up to a space, and takes one with "/" for a path.
  NAME = { format: { with: /\A[^\s\/]+\z/ }, length: { maximum: 100 } }.freeze
  MOST = 1000

  has_many :aliases, -> { order(:name) }, class_name: "CommandAlias", dependent: :delete_all, inverse_of: :command

  validates :name, **NAME
  validates :kind, inclusion: { in: KINDS }
  validates :description, :hint, length: { maximum: 500 }

  scope :for_devices, -> { includes(:aliases) }

  # Makes the list match the assistant's. What is already the same isn't touched, so
  # devices don't get it again.
  def self.replace_list(items)
    transaction do
      existing = includes(:aliases).index_by(&:name)
      existing.except(*items.pluck(:name)).each_value(&:destroy!)
      items.each { |item| (existing[item[:name]] || new).replace(**item) }
    end
  end

  def replace(name: nil, kind: nil, description: nil, hint: nil, aliases: [])
    update!(name:, kind:, description: description.to_s, hint: hint.to_s)
    return if aliases.map(&:to_s).sort == self.aliases.map(&:name).sort

    self.aliases.delete_all
    aliases.each { |name| self.aliases.create!(name:) }
    # Aliases are sent with their command.
    Change.record(self)
  end

  def to_device = { id:, name:, kind:, description:, hint:, aliases: aliases.map(&:name) }
end
