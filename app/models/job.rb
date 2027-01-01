# Something long that the assistant does, alone or with helpers in parallel. The assistant
# sends all of it at every change, and the devices compute when it ends.
# See docs/decisions/0039-work-in-progress.md
class Job < ApplicationRecord
  include Synced

  # How long it stays after its end.
  KEPT = 30.days
  LONGEST_TITLE = 100
  LONGEST_NOTE = 500
  MOST_HELPERS = 12

  belongs_to :channel
  has_many :helpers, -> { order(:position) }, class_name: "JobHelper", dependent: :destroy, inverse_of: :job

  validates :key, format: { with: /\A[a-z0-9-]+\z/ }, length: { maximum: 100 }
  validates :title, presence: true, length: { maximum: LONGEST_TITLE }
  validates :note, length: { maximum: LONGEST_NOTE }
  validates :started_at, presence: true

  scope :for_devices, -> { includes(helpers: %i[ steps shots ]) }

  class << self
    # The whole job as it is now. The same one again changes nothing. A deleted channel took
    # its jobs away, so they don't go to the main one as the messages do.
    def report(key, channel:, helpers:, **about)
      transaction do
        channel = Channel.kept.find_by!(key: channel)
        job = for_devices.find_or_initialize_by(key:)
        before = job.to_device if job.persisted?
        job.update!(channel:, **about)
        job.replace_helpers(helpers)
        job = for_devices.find(job.id)
        # Helpers are sent to the devices with their job.
        Change.record(job) if job.to_device != before
        job
      end
    end

    # Can run at any time, and again after a failure.
    def clean_up = where(ended_at: ..KEPT.ago).find_each(&:destroy!)
  end

  def replace_helpers(helpers)
    raise ActiveRecord::RecordInvalid unless helpers.size.between?(1, MOST_HELPERS) && helpers.pluck(:name).uniq.size == helpers.size

    known = self.helpers.index_by(&:name)
    known.except(*helpers.pluck(:name)).each_value(&:destroy!)
    helpers.each.with_index(1) { |helper, position| (known[helper[:name]] || self.helpers.new).replace(position:, **helper) }
  end

  # The pictures that it has and that didn't arrive yet.
  def missing_shots = helpers.flat_map(&:shots).reject(&:digest).map(&:key)

  def to_device
    { id:, channel_id:, title:, started_at: started_at.utc.iso8601(3), ended_at: ended_at&.utc&.iso8601(3), note:, problem:, helpers: helpers.map(&:to_device) }
  end
end
