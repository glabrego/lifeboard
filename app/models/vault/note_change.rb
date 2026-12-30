module Vault
  # Changes the note of an area or project, and reads it again. The note changes
  # first, because it is the source of truth. See
  # docs/decisions/0019-complete-tasks-in-the-vault.md
  class NoteChange
    def initialize(note, vault: Rails.configuration.x.vault_path)
      @path = note.path
      @vault = vault
    end

    # Gives the text of the note and writes what comes back, if anything does.
    def make
      Lock.hold(@vault) do
        file = NoteFile.new(@vault, @path)
        before = file.read
        after = yield(before)
        file.replace(before, after) if after
      ensure
        # Also when it is refused, so the screen shows what is in the note.
        read_again
      end
    end

    private
      # The note has already changed, so a problem here isn't one with the
      # change. The next reading of the vault tries again.
      def read_again
        Reader.new(@vault).read_task_list(@path)
      rescue StandardError => error
        Rails.logger.error "Note not read after a change: #{error.class}"
      end
  end
end
