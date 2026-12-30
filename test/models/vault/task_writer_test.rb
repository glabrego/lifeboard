require "test_helper"

class Vault::TaskWriterTest < ActiveSupport::TestCase
  TODAY = Date.new(2030, 1, 10)
  HEAD = "---\ntype: area\nupdated-at: 2030-01-01 08:00\n---\n\n# Casa  \n\n"
  TAIL = "\n\n## Notas\n\n\tTexto com espaços   \n\n\n"

  test "completes a task and changes nothing else" do
    assert_completes "- [ ] Trocar a lâmpada 📅 2030-01-09", "- [x] Trocar a lâmpada 📅 2030-01-09 ✅ 2030-01-10"
    assert_completes "- [ ] Sem data", "- [x] Sem data ✅ 2030-01-10"
    assert_completes "* [ ] Com [[Fulano|ele]] ⏫ 📅 2030-01-09 #casa", "* [x] Com [[Fulano|ele]] ⏫ 📅 2030-01-09 #casa ✅ 2030-01-10"
    assert_completes "+ [ ]  Dois  espaços ⏳ 2030-01-08 📅️ 2030-01-09", "+ [x]  Dois  espaços ⏳ 2030-01-08 📅️ 2030-01-09 ✅ 2030-01-10"
  end

  test "keeps spaces and the link to the line at the end" do
    assert_completes "- [ ] Quebra 📅 2030-01-09  ", "- [x] Quebra 📅 2030-01-09 ✅ 2030-01-10  "
    assert_completes "- [ ] Citada 📅 2030-01-09 ^abc-1", "- [x] Citada 📅 2030-01-09 ✅ 2030-01-10 ^abc-1"
    assert_completes "- [ ] Rotina 🔁 every day 📅 2030-01-10 ^abc \t",
      "- [ ] Rotina 🔁 every day 📅 2030-01-11 \t", "- [x] Rotina 🔁 every day 📅 2030-01-10 ✅ 2030-01-10 ^abc \t"
  end

  test "writes the next occurrence of a routine above it" do
    assert_completes "- [ ] Regar #casa 🔽 🔁 every week on Monday, Friday 📅 2030-01-07",
      "- [ ] Regar #casa 🔽 🔁 every week on Monday, Friday 📅 2030-01-11",
      "- [x] Regar #casa 🔽 🔁 every week on Monday, Friday 📅 2030-01-07 ✅ 2030-01-10"
    assert_completes "- [ ] Varrer ♻️ 🔁 every day when done 📅 2030-01-02 #casa",
      "- [ ] Varrer ♻️ 🔁 every day when done 📅 2030-01-11 #casa",
      "- [x] Varrer ♻️ 🔁 every day when done 📅 2030-01-02 #casa ✅ 2030-01-10"
    assert_completes "- [ ] Pagar 📅 2030-01-31 🔁️ every month", "- [ ] Pagar 📅 2030-02-28 🔁️ every month",
      "- [x] Pagar 📅 2030-01-31 🔁️ every month ✅ 2030-01-10"
  end

  test "the description stays below the one that was done" do
    assert_completes "- [ ] Regar 🔁 every day 📅 2030-01-10\n  Só de manhã.\n  - [ ] Encher o regador\n\t- As pequenas",
      "- [ ] Regar 🔁 every day 📅 2030-01-11",
      "- [x] Regar 🔁 every day 📅 2030-01-10 ✅ 2030-01-10\n  Só de manhã.\n  - [ ] Encher o regador\n\t- As pequenas"
  end

  test "keeps line endings and the end of the note" do
    line = "- [ ] Regar 🔁 every day 📅 2030-01-10"
    done = "- [ ] Regar 🔁 every day 📅 2030-01-11\n- [x] Regar 🔁 every day 📅 2030-01-10 ✅ 2030-01-10"

    [ HEAD + line, "#{HEAD}#{line}\n", "#{HEAD}- [ ] Outra\n#{line}\n\n\n" ].each do |note|
      assert_round_trip note, note.sub(line, done), "Regar"
      assert_round_trip note.gsub("\n", "\r\n"), note.sub(line, done).gsub("\n", "\r\n"), "Regar"
    end
    mixed = "#{HEAD}Uma linha\r\n#{line}\r\nOutra\n"
    assert_round_trip mixed, mixed.sub(line, done.sub("\n", "\r\n")), "Regar"
  end

  test "keeps accents as they are written" do
    %i[ nfc nfd ].each do |form|
      note = "#{HEAD}- [ ] Pão e café 🔁 every day 📅 2030-01-10\nÀ mão\n".unicode_normalize(form)
      after = complete(note, "Pão e café".unicode_normalize(form))
      assert_equal note.sub(/^- \[ \](.*)10$/) { "- [ ]#{$1}11\n- [x]#{$1}10 ✅ 2030-01-10" }.b, after.b
    end

    both = "#{HEAD}- [ ] #{"Pão".unicode_normalize(:nfd)}\n- [ ] Pão\n"
    assert_equal both.sub(/- \[ \] Pão$/, "- [x] Pão ✅ 2030-01-10").b, complete(both, "Pão").b
  end

  test "ignores code, nested lists and other notes on the same subject" do
    note = "#{HEAD}```md\n- [ ] Regar 📅 2030-01-09\n```\n- [ ] Molhar\n  - [ ] Regar 📅 2030-01-09\n\n> - [ ] Regar 📅 2030-01-09\n- [ ] Regar 📅 2030-01-09\n"
    assert_round_trip note, note.sub(/- \[ \] Regar 📅 2030-01-09\n\z/, "- [x] Regar 📅 2030-01-09 ✅ 2030-01-10\n"), "Regar"

    assert_refused(:changed_in_vault) { complete(note.sub(/.*\n\z/, ""), known("- [ ] Regar 📅 2030-01-09")) }
  end

  test "doesn't choose between equal tasks, but tells apart the ones that aren't" do
    line = "- [ ] Regar 📅 2030-01-09\n"
    assert_refused(:changed_in_vault) { complete("#{HEAD}#{line}  De manhã\n#{line}", known(line)) }

    note = "#{HEAD}- [ ] Regar 📅 2030-01-08\n#{line}- [ ] Regar ⏫ 📅 2030-01-09\n- [x] Regar 📅 2030-01-09 ✅ 2030-01-09\n"
    assert_round_trip note, note.sub(line, "- [x] Regar 📅 2030-01-09 ✅ 2030-01-10\n"), known(line)
  end

  test "refuses a task that isn't as it was known" do
    task = known("- [ ] Regar 🔽 🔁 every day 📅 2030-01-10")
    [ "", "- [ ] Regar 🔽 🔁 every day 📅 2030-01-11", "- [ ] Regar 🔁 every day 📅 2030-01-10", "- [ ] Regar 🔽 📅 2030-01-10",
      "- [ ] Regar tudo 🔽 🔁 every day 📅 2030-01-10", "- [x] Regar 🔽 🔁 every day 📅 2030-01-10 ✅ 2030-01-10",
      "- [-] Regar 🔽 🔁 every day 📅 2030-01-10" ].each do |line|
      assert_refused(:changed_in_vault) { complete("#{HEAD}#{line}\n", task) }
    end
  end

  test "refuses routines it can't repeat" do
    [ "🔁 every weekday 📅 2030-01-10", "🔁 Every day 📅 2030-01-10", "🔁 every day", "🔁 every day 📅 2030-13-40",
      "🔁 every day ⏳ 2030-01-09 📅 2030-01-10", "🛫 2030-01-09 🔁 every day 📅 2030-01-10", "➕ 2030-01-01 🔁 every day 📅 2030-01-10",
      "🆔 abc 🔁 every day 📅 2030-01-10", "🔁 every day 📅 2030-01-10 ⛔ abc", "🔁 every day 📅 2030-01-10 mais texto",
      "🔁 every day 📅 2030-01-10 📅 2030-01-11", "🔁 every day 🔁 every week 📅 2030-01-10" ].each do |signs|
      assert_refused(:unsupported_recurrence, signs) { complete("#{HEAD}- [ ] Regar #{signs}\n") }
    end
  end

  test "refuses marks and signs it doesn't know" do
    [ "- [/] Regar", "- [?] Regar", "- [ ] Regar ✅ 2030-01-09", "- [ ] Regar ❌ 2030-01-09", "- [ ] Regar 🏁 delete" ].each do |line|
      assert_refused(:unsupported_task, line) { complete("#{HEAD}#{line}\n") }
    end
  end

  test "reopens a routine only when the next occurrence is what was written" do
    following = "- [ ] Regar 🔁 every day 📅 2030-01-11\n"
    done = "- [x] Regar 🔁 every day 📅 2030-01-10 ✅ 2030-01-10\n"
    assert_equal "#{HEAD}- [ ] Regar 🔁 every day 📅 2030-01-10\n", reopen(HEAD + following + done, known(done))

    [ "", following.sub("Regar", "Regar tudo"), following.sub("11", "12"), "#{following}  Detalhe\n", "#{following}\n",
      "- [x] Regar 🔁 every day 📅 2030-01-11 ✅ 2030-01-10\n", following.sub("\n", " \n") ].each do |above|
      assert_refused(:next_changed, above) { reopen(HEAD + above + done, known(done)) }
    end
    assert_refused(:next_changed) { reopen(HEAD + done + following, known(done)) }
  end

  test "reopens what was completed in Obsidian" do
    assert_equal "#{HEAD}- [ ] Regar #casa\n", reopen("#{HEAD}- [X] Regar ✅ 2030-01-10 #casa\n", known("- [x] Regar ✅ 2030-01-10 #casa"))
    assert_refused(:unsupported_task) { reopen("#{HEAD}- [x] Regar\n", known("- [x] Regar")) }
  end

  test "postpones a task and changes only its date" do
    assert_postpones "- [ ] Podar ⏫ 📅 2030-01-09 #casa ^abc  ", "- [ ] Podar ⏫ 📅 2030-01-14 #casa ^abc  "
    assert_postpones "- [ ] Podar ⏳ 2030-01-08 📅️ 2030-01-09\n  Só os galhos secos.", "- [ ] Podar ⏳ 2030-01-08 📅️ 2030-01-14\n  Só os galhos secos."
    assert_postpones "- [ ] Sem  data #casa ^abc", "- [ ] Sem  data #casa 📅 2030-01-14 ^abc"
    assert_postpones "- [ ] Quebrada 📅 2030-13-40", "- [ ] Quebrada 📅 2030-01-14"
  end

  test "doesn't postpone routines, what is done or what has two dates" do
    [ "- [ ] Regar 🔁 every day 📅 2030-01-10", "- [ ] Regar 🔁 every weekday 📅 2030-01-10", "- [x] Regar 📅 2030-01-10 ✅ 2030-01-10",
      "- [-] Regar 📅 2030-01-10", "- [/] Regar", "- [ ] Regar 📅 2030-01-10 📅 2030-01-11" ].each do |line|
      assert_refused(:unsupported_task, line) { postpone("#{HEAD}#{line}\n") }
    end
    assert_refused(:changed_in_vault) { postpone("#{HEAD}- [ ] Regar 📅 2030-01-11\n", known("- [ ] Regar 📅 2030-01-10")) }
  end

  private
    def assert_postpones(line, result)
      note = "#{HEAD}- [ ] Antes 📅 2030-01-09\n#{line}\n- [ ] Depois#{TAIL}"
      assert_equal note.sub(line) { result }.b, postpone(note, known(line)).b
      assert_equal note.sub(line) { result }.gsub("\n", "\r\n").b, postpone(note.gsub("\n", "\r\n"), known(line)).b
    end

    def postpone(note, task = tasks(note).last) = Vault::TaskWriter.new(note, task).postpone(to: Date.new(2030, 1, 14))

    # The last task of the lines, among others, and with its end of line.
    def assert_completes(line, *result)
      note = "#{HEAD}- [ ] Antes 📅 2030-01-09\n#{line}\n- [ ] Depois#{TAIL}"
      assert_round_trip note, note.sub(line) { result.join("\n") }, known(line.lines.first)
    end

    def assert_round_trip(note, expected, task)
      task = tasks(note).reverse.find { |found| found[:text] == task } if task.is_a?(String)
      after = complete(note, task)
      assert_equal expected.b, after.b
      assert_equal note.b, reopen(after, task.merge(status: "done", done_on: TODAY)).b
    end

    def assert_refused(code, message = nil, &)
      assert_equal code, assert_raises(Vault::Refused, *message, &).code, message
    end

    def complete(note, task = tasks(note).last)
      task = tasks(note).find { |found| found[:text] == task } if task.is_a?(String)
      Vault::TaskWriter.new(note, task).complete(on: TODAY)
    end

    def reopen(note, task) = Vault::TaskWriter.new(note, task).reopen
    def tasks(note) = Vault::TaskList.new(note).tasks
    def known(line) = tasks("#{HEAD}#{line}").sole
end
