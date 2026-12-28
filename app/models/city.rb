class City < ApplicationRecord
  has_many :forecast_hours, -> { order(:starts_at) }, dependent: :delete_all, inverse_of: :city
end
