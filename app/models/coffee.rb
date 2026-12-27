class Coffee < ApplicationRecord
  belongs_to :note
  has_many :brews, -> { order(:position) }, dependent: :delete_all, inverse_of: :coffee

  scope :recent_first, -> { includes(:brews, :note).sort_by { |coffee| coffee.last_brewed_on || Date.new(0) }.reverse }

  def full_name = [ name, package.presence ].compact.join(", ")
  def first_brewed_on = brews.map(&:brewed_on).min
  def last_brewed_on = brews.map(&:brewed_on).max
end
