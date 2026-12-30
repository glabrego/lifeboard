module Vault
  # A task that is done, in its note and here.
  class Completion
    def initialize(task, vault: Rails.configuration.x.vault_path)
      @task = task
      @vault = vault
    end

    # Trying again after losing the connection doesn't complete the next
    # occurrence, because it is another task.
    def create
      change("done") { |writer| writer.complete(on: Date.current) }
    end

    # Only fixes a wrong tap. The history isn't changed here.
    def destroy
      change("open") do |writer|
        raise Refused, :only_today unless @task.done_on == Date.current
        writer.reopen
      end
    end

    private
      def change(status)
        NoteChange.new(@task.project.note, vault: @vault).make do |note|
          yield TaskWriter.new(note, @task) unless @task.reload.status == status
        end
      end
  end
end
