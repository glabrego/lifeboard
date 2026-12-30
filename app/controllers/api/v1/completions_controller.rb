class Api::V1::CompletionsController < Api::BaseController
  include ChangesNotes

  def create
    completion.create
    head :no_content
  end

  def destroy
    completion.destroy
    head :no_content
  end

  private
    def completion = Vault::Completion.new(Task.find(params[:task_id]))
end
