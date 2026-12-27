class Setting < ApplicationRecord
  # Identifies this database, so devices start over if it is rebuilt.
  def self.epoch = create_with(value: SecureRandom.uuid).find_or_create_by!(name: "epoch").value
end
