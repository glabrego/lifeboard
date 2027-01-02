module Vault
  # Copies what Lifeboard needs from the notes to the database. Only some
  # changes to tasks go the other way: see NoteChange.
  # See docs/decisions/0007-vault-as-source-of-truth.md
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

      lists, changed = Lock.hold(@vault) { read_task_lists }
      changed += diaries.filter_map { |file| read_diary(file) } + logs.filter_map { |file| read_log(file) }
      paths = (diaries + lists.keys + logs).to_set { |file| relative(file) }
      removed = Note.pluck(:path).reject { |path| paths.include?(path) }
      Note.where(path: removed).destroy_all
      (changed + removed).tap { |all| Image.delete_unused if all.any? }
    end

    # Reads one note right after changing it. Whoever calls holds the lock.
    def read_task_list(path)
      file = @vault.join(path)
      return unless file.file?

      list = TaskList.new(file.read(encoding: "UTF-8"))
      read_tasks(file, list) if list.found?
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

      # Nothing can change a note between reading it and saving its tasks.
      def read_task_lists
        lists = task_lists
        raise Unavailable, "no areas or projects found in the vault" if lists.empty?

        [ lists, lists.filter_map { |file, list| read_tasks(file, list) } ]
      end

      # Areas come first, because projects refer to them. Other notes in the same
      # folder are only looked at, and nothing about them is kept.
      def task_lists
        known = Note.joins(:project).pluck(:path).to_set
        lists = @vault.glob(TaskList::PATTERN).sort.to_h do |file|
          text = file.read(encoding: "UTF-8")
          # An empty file is more likely a sync problem than a note that changed.
          [ file, text.blank? && known.include?(relative(file)) ? nil : TaskList.new(text) ]
        end
        lists.select { |_, list| list.nil? || list.found? }.sort_by { |file, list| [ list&.kind == "area" ? 0 : 1, file.to_s ] }.to_h
      end

      def read_tasks(file, list)
        return unless list

        name = file.basename(".md").to_s.unicode_normalize(:nfc)
        area = list.area_name && Project.find_by(kind: "area", name: list.area_name.unicode_normalize(:nfc))
        content = [ list.kind, list.archived?, list.tasks.to_json ]
        read_note(file, digest: [ TaskList::VERSION, area&.id.to_s, *content ]) do |note|
          project = note.project || note.build_project
          project.update!(name:, area:, kind: list.kind, archived: list.archived?)
          project.replace_tasks(list.tasks)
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
            day.update!(date:, weather: log.weather, day_off: log.day_off?)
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
            image = import_image(content[:name]) || (content[:copy] && import_image(content[:copy]))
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

      def import_image(name)
        file = find_image(name)
        Image.import(file, path: relative(file)) if file
      end

      # Notes refer to images only by name, wherever they are.
      def find_image(name) = images[key(name)]

      def images = @images ||= @vault.glob(IMAGES, File::FNM_CASEFOLD).index_by { |file| key(file.basename.to_s) }

      # The same accent can be stored in two ways.
      def key(name) = File.basename(name).unicode_normalize(:nfc)

      def relative(file) = file.relative_path_from(@vault).to_s
  end
end
