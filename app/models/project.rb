# A note with tasks: an area, which never ends, or a project, which may belong
# to one.
class Project < ApplicationRecord
  include Synced

  KINDS = %w[ area project ].freeze

  belongs_to :note
  belongs_to :area, class_name: "Project", optional: true
  has_many :projects, foreign_key: :area_id, inverse_of: :area
  has_many :tasks, -> { order(:position) }, dependent: :destroy, inverse_of: :project

  before_destroy { projects.each { |project| project.update!(area: nil) } }

  scope :for_devices, -> { includes(:area) }

  # Makes the tasks match the ones read from the note. A task keeps its identity
  # when it is done or postponed. Each time a routine is done is another task.
  def replace_tasks(contents)
    keys = [ %i[ text due_on done_on ], %i[ text due_on ], %i[ text ] ]
    # What was done goes first: a routine done early can be due again on the same
    # date, and the next occurrence would take its place.
    done = contents.select { |content| content[:status] == "done" }
    matches, left = Pairing.match(tasks, done, *keys.first(2))
    others, removed = Pairing.match(left, contents.reject { |content| matches[content] }, *keys)
    matches.merge!(others)
    removed.each(&:destroy!)
    contents.each.with_index(1) { |content, position| (matches[content] || tasks.new).update!(position:, **content) }
    tasks.reset
  end

  # Tasks of work are left out on days off.
  def work?
    name = Rails.configuration.x.work_area
    name.present? && [ self.name, area&.name ].include?(name)
  end

  def to_device = { id:, name:, kind:, area_id:, archived:, work: work? }
end
