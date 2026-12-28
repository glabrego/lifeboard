module Vault
  # A task that is done, in its note and here. The note changes first, because it
  # is the source of truth. See docs/decisions/0019-complete-tasks-in-the-vault.md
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
        Lock.hold(@vault) do
          next if @task.reload.status == status

          path = @task.project.note.path
          begin
            file = NoteFile.new(@vault, path)
            before = file.read
            file.replace(before, yield(TaskWriter.new(before, @task)))
          ensure
            # Also when it is refused, so the screen shows what is in the note.
            read_again(path)
          end
        end
      end

      # The note has already changed, so a problem here isn't one with the
      # change. The next reading of the vault tries again.
      def read_again(path)
        Reader.new(@vault).read_task_list(path)
      rescue StandardError => error
        Rails.logger.error "Note not read after a change: #{error.class}"
      end
  end
end
