# Who does a part of a job, with its steps in order. They are sent to the devices with it.
class JobHelper < ApplicationRecord
  STATES = %w[ waiting working stopped done ].freeze
  LONGEST_NAME = 60
  LONGEST_NOW = 200
  MOST_STEPS = 12
  MOST_SHOTS = 6

  belongs_to :job
  has_many :steps, -> { order(:position) }, class_name: "JobStep", dependent: :delete_all, inverse_of: :helper
  has_many :shots, -> { order(:position) }, class_name: "JobShot", dependent: :destroy, inverse_of: :helper

  validates :name, presence: true, length: { maximum: LONGEST_NAME }
  validates :state, inclusion: { in: STATES }
  validates :now, length: { maximum: LONGEST_NOW }

  def replace(steps: [], shots: [], **about)
    raise ActiveRecord::RecordInvalid if steps.size > MOST_STEPS || shots.size > MOST_SHOTS

    update!(about)
    replace_steps(steps)
    replace_shots(shots)
  end

  def to_device
    { id:, name:, state:, now:, now_at: now_at&.utc&.iso8601(3), after:, started_at: started_at&.utc&.iso8601(3), steps: steps.map(&:to_device), shots: shots.filter_map(&:digest) }
  end

  private
    def replace_steps(steps)
      known = self.steps.to_a
      known.drop(steps.size).each(&:destroy!)
      steps.each.with_index(1) { |step, position| (known[position - 1] || self.steps.new).update!(position:, **step) }
    end

    def replace_shots(keys)
      known = self.shots.index_by(&:key)
      known.except(*keys).each_value(&:destroy!)
      keys.each.with_index(1) { |key, position| (known[key] || self.shots.new(key:)).update!(position:) }
    end
end
