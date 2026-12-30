# See docs/decisions/0037-postpone-and-create-tasks.md
class Api::V1::TasksController < Api::BaseController
  include ChangesNotes

  def create
    project = Project.find(params[:project_id])
    task = Vault::NewTask.new(text: params[:text], priority: params[:priority], due_on: (date if params[:due_on]))
    Vault::NoteChange.new(project.note).make { |note| task.add_to(note) }
    head :no_content
  end

  # Only the date changes here.
  def update
    task = Task.find(params[:id])
    to = date
    Vault::NoteChange.new(task.project.note).make do |note|
      Vault::TaskWriter.new(note, task).postpone(to:) unless task.reload.due_on == to
    end
    head :no_content
  end

  private
    def date
      date = Date.iso8601(params[:due_on])
      raise Vault::Refused, :invalid_date if date.past?
      date
    rescue Date::Error, TypeError
      raise Vault::Refused, :invalid_date
    end
end
