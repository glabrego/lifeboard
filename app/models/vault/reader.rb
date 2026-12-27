module Vault
  # Copies what Lifeboard needs from the notes to the database. Data only flows
  # this way. See docs/decisions/0007-vault-as-source-of-truth.md
  class Reader
    class Unavailable < StandardError; end

    def initialize(path = Rails.configuration.x.vault_path)
      @vault = Pathname(path)
    end

    # Returns the paths of the notes that changed.
    def read
      files = @vault.glob(BrewDiary::PATTERN).sort
      # An empty folder is more likely a sync or permission problem than a
      # vault without notes, so the last data is kept.
      raise Unavailable, "no brew diaries found in the vault" if files.empty?

      changed = files.filter_map { |file| read_diary(file) }
      paths = files.map { |file| relative(file) }
      removed = Note.where.not(path: paths).destroy_all.map(&:path)
      changed + removed
    end

    private
      def read_diary(file)
        text = file.read(encoding: "UTF-8")
        path = relative(file)
        digest = Digest::SHA256.hexdigest("#{BrewDiary::VERSION}\n#{text}")
        note = Note.find_or_initialize_by(path:)
        return if note.digest == digest

        diary = BrewDiary.new(text)
        Note.transaction do
          note.update!(digest:, problems: diary.problems)
          replace(note, diary) if diary.readable?
        end
        path
      end

      def replace(note, diary)
        coffee = note.coffee || note.build_coffee
        coffee.update!(diary.coffee)
        # Brews keep their identity by position, so devices only download the
        # rows that changed.
        existing = coffee.brews.index_by(&:position)
        diary.brews.each.with_index(1) do |brew, position|
          (existing.delete(position) || coffee.brews.new(position:)).update!(brew)
        end
        existing.each_value(&:destroy!)
      end

      def relative(file) = file.relative_path_from(@vault).to_s
  end
end
