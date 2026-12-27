# A note in the vault that Lifeboard has read.
class Note < ApplicationRecord
  has_one :coffee, dependent: :destroy

  def obsidian_url
    vault = Rails.configuration.x.vault_path.basename.to_s
    "obsidian://open?#{{ vault:, file: path.delete_suffix(".md") }.to_query.gsub("+", "%20")}"
  end
end
