class QuestionOption < ApplicationRecord
  belongs_to :question

  validates :label, :value, presence: true

  def to_device = { id:, label:, style:, chosen: }
end
