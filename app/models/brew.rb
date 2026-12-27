class Brew < ApplicationRecord
  include Synced

  belongs_to :coffee

  scope :for_devices, -> { all }

  def to_device
    {
      id:, coffee_id:, position:, date: brewed_on.iso8601, method: brew_method, grinder:, setup:, grind:, clicks:,
      dose_g: dose_g&.to_f, duration:, duration_s:, yield_g: yield_g&.to_f, ratio:, water_ml:, temperature_c:, result:
    }
  end
end
