module Vault
  # Copies what Lifeboard needs from the notes to the database. Data only flows
  # this way. See docs/decisions/0007-vault-as-source-of-truth.md
  class Reader
    class Unavailable < StandardError; end

    IMAGES = "_Attachments/**/*.{png,jpg,jpeg,webp,gif,heic}"

    def initialize(path = Rails.configuration.x.vault_path)
      @vault = Pathname(path)
    end

    # Returns the paths of the notes that changed.
    def read
      diaries = @vault.glob(BrewDiary::PATTERN).sort
      # The latest days first, because the first read takes longer.
      logs = @vault.glob(DailyLog::PATTERN).sort.reverse
      # An empty folder is more likely a sync or permission problem than a
      # vault without notes, so the last data is kept.
      raise Unavailable, "no brew diaries found in the vault" if diaries.empty?
      raise Unavailable, "no daily notes found in the vault" if logs.empty?

      changed = diaries.filter_map { |file| read_diary(file) } + logs.filter_map { |file| read_log(file) }
      paths = (diaries + logs).to_set { |file| relative(file) }
      removed = Note.pluck(:path).reject { |path| paths.include?(path) }
      Note.where(path: removed).destroy_all
      (changed + removed).tap { |all| Image.delete_unused if all.any? }
    end

    private
      def read_diary(file)
        text = file.read(encoding: "UTF-8")
        read_note(file, digest: [ BrewDiary::VERSION, text ]) do |note|
          diary = BrewDiary.new(text)
          note.update!(problems: diary.problems)
          replace(note, diary) if diary.readable?
        end
      end

      def read_log(file)
        date = Date.strptime(file.basename(".md").to_s, "%Y-%m-%d")
        text = file.read(encoding: "UTF-8")
        log = DailyLog.new(text)
        # An image can arrive after the note, or be replaced without changing it.
        stamps = log.image_names.map { |name| find_image(name)&.then { |image| Image.stamp(image) } }

        read_note(file, digest: [ DailyLog::VERSION, text, *stamps ]) do |note|
          if log.found?
            day = note.day || note.build_day
            day.update!(date:, weather: log.weather)
            day.replace_entries(log.entries.map { |entry| with_images(entry) })
          elsif text.present? # An empty file is more likely a sync problem.
            note.day&.destroy!
          end
        end
      rescue Date::Error
        nil
      end

      # Images that don't exist or can't be read are left out.
      def with_images(entry)
        cards = entry[:cards].map do |card|
          images = card[:images].filter_map do |content|
            file = find_image(content[:name])
            image = file && Image.import(file, path: relative(file))
            { image:, **content.slice(:position, :theme) } if image
          end
          { **card, images: }
        end
        { **entry, cards: }
      end

      def read_note(file, digest:)
        path = relative(file)
        digest = Digest::SHA256.hexdigest(digest.join("\n"))
        note = Note.find_or_initialize_by(path:)
        return if note.digest == digest

        Note.transaction do
          note.update!(digest:)
          yield note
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

      # Notes refer to images only by name, wherever they are.
      def find_image(name) = images[key(name)]

      def images = @images ||= @vault.glob(IMAGES, File::FNM_CASEFOLD).index_by { |file| key(file.basename.to_s) }

      # The same accent can be stored in two ways.
      def key(name) = File.basename(name).unicode_normalize(:nfc)

      def relative(file) = file.relative_path_from(@vault).to_s
  end
end
