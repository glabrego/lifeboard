require "test_helper"

class DayTest < ActiveSupport::TestCase
  setup do
    @day = Note.create!(path: "Journal/2030/01/2030-01-01.md", digest: "x").create_day!(date: "2030-01-01")
    write("- 08:00 — Um #log/cafe", "- 09:00 — Dois\n  > [!place] Lugar\n  > [Rua](https://example.com)", "- Sem hora")
    @ids = ids
    @last_change = Change.maximum(:id)
  end

  test "an entry keeps its identity when only one thing about it changes" do
    write("- 07:00 — Novo", "- 08:00 — Um, corrigido #log/cafe", "- 09:30 — Dois\n  > [!place] Lugar\n  > [Rua](https://example.com)", "- Sem hora")

    assert_equal @ids, ids.drop(1)
    assert_equal [ "Novo", "Um, corrigido #log/cafe", "Dois", "Sem hora" ], @day.log_entries.pluck(:text)
  end

  test "an entry is another one when its time and its text change" do
    write("- 08:15 — Outro", "- 09:00 — Dois\n  > [!place] Lugar\n  > [Rua](https://example.com)", "- Sem hora")

    assert_equal @ids.drop(1), ids.drop(1)
    assert_not_includes @ids, ids.first
  end

  test "identical entries stay apart, and a change of order keeps them" do
    write("- 09:00 — Dois", "- 09:00 — Dois", "- 08:00 — Um #log/cafe")

    assert_equal 3, ids.uniq.size
    assert_equal @ids[1], ids.first
    assert_equal @ids[0], ids.last
  end

  test "sends only the entries that changed, including their tags and cards" do
    write("- 08:00 — Um #log/cafe", "- 09:00 — Dois\n  > [!place] Lugar\n  > [Rua Nova](https://example.com)", "- Sem hora")
    assert_equal [ @ids[1] ], changed

    write("- 08:00 — Um #log/cafe", "- 09:00 — Dois\n  > [!place] Lugar\n  > [Rua Nova](https://example.com)", "- Sem hora")
    assert_equal [ @ids[1] ], changed
  end

  test "sends an entry again when its numbers change" do
    line = "- 10:00 — [Caminhei](https://www.strava.com/activities/1) 5,0 km em 50 min #log/esporte"
    write(line)
    entry = @day.log_entries.sole
    assert_equal({ kind: "walk", distance_m: 5000, duration_s: 3000 }, entry.to_device[:workout])

    @last_change = Change.maximum(:id)
    write(line)
    assert_empty changed
    write(line.sub("5,0", "5,5"))
    assert_equal [ entry.id ], changed
    assert_equal 5500, Workout.sole.distance_m

    write("- 10:00 — Só texto")
    assert_equal 0, Workout.count
  end

  test "removes tags and cards with their entry" do
    write

    assert_equal [ 0, 0, 0 ], [ LogEntry, LogEntryTag, LogCard ].map(&:count)
    assert_equal @ids.sort, changed.sort
  end

  private
    def write(*lines) = @day.replace_entries(Vault::DailyLog.new("## Log\n#{lines.join("\n")}\n").entries)
    def ids = @day.log_entries.pluck(:id)
    def changed = Change.where(record_type: "LogEntry", id: (@last_change + 1)..).pluck(:record_id)
end
