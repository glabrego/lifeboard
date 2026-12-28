require "zlib"

# A daily copy of the database, in a folder that is also kept somewhere else.
# See docs/decisions/0021-daily-backups.md
class Backup
  class Failed < StandardError; end

  DAYS = 14
  MONTHS = 12
  NAME = /\Alifeboard-(\d{4}-\d{2}-\d{2})\.sqlite3\.gz\z/

  def self.folder = Rails.configuration.x.backup_path

  def initialize(database: ActiveRecord::Base.connection_db_config.database, folder: self.class.folder)
    @database = database.to_s
    @folder = Pathname(folder)
  end

  def take(today = Date.current)
    Dir.mktmpdir do |dir|
      copy = File.join(dir, "copy.sqlite3")
      copy_database_to(copy)
      check(copy)
      compress(copy, @folder.join("lifeboard-#{today.iso8601}.sqlite3.gz"))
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
    # a good one.
    def compress(from, to)
      @folder.mkpath
      draft = to.sub_ext(".partial")
      Zlib::GzipWriter.open(draft.to_s) { |gzip| File.open(from, "rb") { |file| IO.copy_stream(file, gzip) } }
      File.chmod(0o600, draft)
      written = Zlib::GzipReader.open(draft.to_s) { |gzip| Digest::SHA256.hexdigest(gzip.read) }
      raise Failed, "The backup is different from the copy" unless written == Digest::SHA256.file(from).hexdigest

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
