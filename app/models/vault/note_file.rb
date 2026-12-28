module Vault
  # The file of the note of an area or project, to be changed without losing
  # what others write to it. It is never created.
  class NoteFile
    # On a Mac, a clone also keeps the creation date, which Obsidian shows.
    COPY = [ "/bin/cp", RUBY_PLATFORM.include?("darwin") ? "-pc" : "-p" ].freeze

    def initialize(vault, path)
      @vault = Pathname(vault)
      @path = path
    end

    def read
      text = attempt { File.binread(file) }.force_encoding(Encoding::UTF_8)
      raise Refused, :changed_in_vault unless text.valid_encoding? && TaskList.new(text).found?
      text
    end

    # Sync tools must never see half of a note, so the new one is prepared
    # outside the vault and takes the place of the old one at once.
    def replace(before, after)
      attempt do
        note = file
        draft = Rails.configuration.x.drafts_path.tap(&:mkpath).join("#{SecureRandom.uuid}.md")
        # A copy brings the permissions and the other attributes of the note.
        system(*COPY, note.to_s, draft.to_s, exception: true)
        File.open(draft, "wb") { |copy| copy.write(after); copy.fsync }
        ensure_unchanged(File.binread(note), before)
        move(draft, note) || write_in_place(note, before, after)
      ensure
        FileUtils.rm_f(draft) if draft
      end
    end

    private
      def attempt
        yield
      rescue SystemCallError, RuntimeError => error
        Rails.logger.error "Note not read or changed: #{error.class}"
        raise Refused, :vault_unavailable
      end

      # The real file, so a link is followed and not replaced.
      def file
        raise Refused, :changed_in_vault unless File.fnmatch?(TaskList::PATTERN, @path, File::FNM_PATHNAME)

        file = @vault.join(@path)
        raise Refused, :changed_in_vault unless file.file?
        file = file.realpath
        raise Refused, :changed_in_vault unless file.to_s.start_with?("#{@vault.realpath}/")
        raise Refused, :vault_unavailable unless file.writable?
        file
      end

      # A file can't be moved to another volume.
      def move(draft, note)
        File.rename(draft, note)
      rescue Errno::EXDEV
        false
      end

      def ensure_unchanged(now, before)
        raise Refused, :changed_in_vault unless now == before.b
      end

      def write_in_place(note, before, after)
        File.open(note, "r+b") do |file|
          ensure_unchanged(file.read, before)
          overwrite(file, after)
        rescue SystemCallError
          overwrite(file, before)
          raise
        end
      end

      def overwrite(file, text)
        file.rewind
        file.write(text)
        file.flush
        file.truncate(text.bytesize)
        file.fsync
      end
  end
end
