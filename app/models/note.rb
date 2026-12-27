# A note in the vault that Lifeboard has read.
class Note < ApplicationRecord
  has_one :coffee, dependent: :destroy
  has_one :day, dependent: :destroy
  has_one :project, dependent: :destroy

  # Problems are shown with the coffee, so they are part of its copy.
  after_update { Change.record(coffee) if coffee && saved_change_to_problems? }

  # Links between notes use only the name.
  def name = File.basename(path, ".md")
end
