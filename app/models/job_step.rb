# A step of a helper. Without minutes, nobody knows when the job ends.
class JobStep < ApplicationRecord
  LONGEST_NAME = 60
  # A week.
  MINUTES = 1..10_080

  belongs_to :helper, class_name: "JobHelper", foreign_key: :job_helper_id, inverse_of: :steps

  validates :name, presence: true, length: { maximum: LONGEST_NAME }
  validates :minutes, numericality: { only_integer: true, in: MINUTES }, allow_nil: true

  def to_device = { name:, minutes:, done_at: done_at&.utc&.iso8601(3) }
end
