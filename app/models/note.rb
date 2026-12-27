# A note in the vault that Lifeboard has read.
class Note < ApplicationRecord
  has_one :coffee, dependent: :destroy

  # Problems are shown with the coffee, so they are part of its copy.
  after_update { Change.record(coffee) if coffee && saved_change_to_problems? }

  def obsidian_url
    vault = Rails.configuration.x.vault_path.basename.to_s
    "obsidian://open?#{{ vault:, file: path.delete_suffix(".md") }.to_query.gsub("+", "%20")}"
  end
end
