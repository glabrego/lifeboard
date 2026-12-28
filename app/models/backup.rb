require "zlib"

# A daily copy of the database, encrypted, in a folder that is also kept
# somewhere else.
# See docs/decisions/0021-daily-backups.md
class Backup
  class Failed < StandardError; end

  DAYS = 14
  MONTHS = 12
  NAME = /\Alifeboard-(\d{4}-\d{2}-\d{2})\.sqlite3\.gz\.sealed\z/

  def self.folder = Rails.configuration.x.backup_path

  def initialize(database: ActiveRecord::Base.connection_db_config.database, folder: self.class.folder,
                 key: Rails.configuration.x.backup_key)
    @database = database.to_s
    @key = key
    @folder = Pathname(folder)
  end

  def take(today = Date.current)
    Dir.mktmpdir do |dir|
      copy = File.join(dir, "copy.sqlite3")
      copy_database_to(copy)
      check(copy)
      save(File.binread(copy), @folder.join("lifeboard-#{today.iso8601}.sqlite3.gz.sealed"))
    end
    delete_old
  end

  private
    # Includes what is still only in the write-ahead log, without stopping anyone.
    def copy_database_to(path)
      open_database(@database) { |database| database.execute("VACUUM INTO ?", [ path ]) }
    end

    def check(path)
      result = open_database(path) { |database| database.get_first_value("PRAGMA integrity_check") }
      raise Failed, "The copy is damaged: #{result}" unless result == "ok"
    end

    # Under another name until it is complete, so half a backup never looks like
    # a good one. Nothing readable is ever written to the folder.
    def save(content, to)
      @folder.mkpath
      draft = to.sub_ext(".partial")
      draft.binwrite(Lifeboard::Sealed.seal(Zlib.gzip(content), @key), perm: 0o600)
      raise Failed, "The backup is different from the copy" unless Zlib.gunzip(Lifeboard::Sealed.open(draft.binread, @key)) == content

      draft.rename(to)
    ensure
      draft&.delete if draft&.exist?
    end

    # Keeps the last days, and the first backup of each of the last months.
    def delete_old
      backups = @folder.children.filter_map { |path| [ $1, path ] if path.basename.to_s =~ NAME }.sort.to_h
      days = backups.keys.last(DAYS)
      months = backups.keys.group_by { |date| date.first(7) }.values.map(&:first).last(MONTHS)
      backups.except(*days, *months).each_value(&:delete)
    end

    def open_database(path)
      database = SQLite3::Database.new(path, readonly: true)
      database.busy_timeout = 5000
      yield database
    ensure
      database&.close
    end
end
