class Brew < ApplicationRecord
  belongs_to :coffee

  scope :chronological, -> { order(:brewed_on, :coffee_id, :position) }
  scope :since, ->(date) { where(brewed_on: date..) }
end
