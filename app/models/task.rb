# A line with a checkbox in the note of a project or area. The text is what was
# written, with its Markdown.
class Task < ApplicationRecord
  include Synced

  belongs_to :project

  scope :for_devices, -> { all }

  def to_device
    { id:, project_id:, position:, text:, description:, status:, priority:, recurrence:, due_on: due_on&.iso8601, done_on: done_on&.iso8601 }
  end
end
