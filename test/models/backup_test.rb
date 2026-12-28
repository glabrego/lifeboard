require "test_helper"

class BackupTest < ActiveSupport::TestCase
  setup do
    @dir = Pathname(Dir.mktmpdir)
    @database = SQLite3::Database.new(@dir.join("live.sqlite3").to_s)
    @database.execute("PRAGMA journal_mode = WAL")
    @database.execute("CREATE TABLE edits (title TEXT)")
    @database.execute("INSERT INTO edits VALUES ('Reunião inventada')")
    @key = "ab" * 32
    @backup = Backup.new(database: @dir.join("live.sqlite3"), folder: @dir.join("backups"), key: @key)
  end

  teardown do
    @database.close
    @dir.rmtree
  end

  test "copies everything, including what is still in the write-ahead log" do
    assert_operator @dir.join("live.sqlite3-wal").size, :>, 0
    @backup.take(Date.new(2030, 1, 10))

    file = @dir.join("backups/lifeboard-2030-01-10.sqlite3.gz.sealed")
    assert_equal [ file ], @dir.join("backups").children
    assert_equal 0o600, file.stat.mode & 0o777
    @dir.join("copy.sqlite3").binwrite(Zlib.gunzip(Lifeboard::Sealed.open(file.binread, @key)))
    copy = SQLite3::Database.new(@dir.join("copy.sqlite3").to_s)
    assert_equal [ [ "Reunião inventada" ] ], copy.execute("SELECT title FROM edits")
    copy.close
  end

  test "keeps the last days and one for each month, and nothing else is deleted" do
    folder = @dir.join("backups").tap(&:mkpath)
    folder.join("notes.txt").write("mine")
    (Date.new(2028, 11, 1)..Date.new(2030, 1, 9)).each { |day| folder.join("lifeboard-#{day}.sqlite3.gz.sealed").write("") }
    @backup.take(Date.new(2030, 1, 10))

    kept = folder.children.map { |path| path.basename.to_s[/\d{4}-\d{2}-\d{2}/] || path.basename.to_s }.sort
    months = (0..11).map { |back| (Date.new(2030, 1, 1) << back).to_s }
    days = (Date.new(2029, 12, 28)..Date.new(2030, 1, 10)).map(&:to_s)
    assert_equal (months | days).sort + [ "notes.txt" ], kept
  end

  test "a failure leaves the older backups alone and no partial file" do
    @backup.take(Date.new(2030, 1, 9))
    @database.close
    @dir.join("live.sqlite3").binwrite("not a database, only some text that is long enough")
    @dir.glob("live.sqlite3-*").each(&:delete)

    assert_raises(SQLite3::Exception) { @backup.take(Date.new(2030, 1, 10)) }
    assert_equal [ "lifeboard-2030-01-09.sqlite3.gz.sealed" ], @dir.join("backups").children.map { |path| path.basename.to_s }
  end
end
