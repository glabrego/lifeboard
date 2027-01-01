require "test_helper"

class ChangesTest < ActionDispatch::IntegrationTest
  test "works before anything was read" do
    feed = changes

    assert_equal [ [] ] * 13, feed["collections"].values.map { |collection| collection["saved"] }
    assert_nil feed["source"]["read_at"]
  end

  test "sends everything first and then only what changed" do
    with_vault do |vault|
      read_vault(vault)
      first = changes
      assert first["reset"]
      assert_equal [ 2, 6, 2, 5, 3, 6, 0, 0, 0, 0, 0, 0, 0 ], sizes(first)
      assert_empty sizes(changes(first)).reject(&:zero?)

      edit(vault, IMAGINARIO, "Um pouco amargo", "Amargo")
      read_vault(vault)
      second = changes(first)

      assert_not second["reset"]
      assert_equal [ 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0 ], sizes(second)
      assert_equal "Amargo", second["collections"]["brews"]["saved"].sole["result"]
    end
  end

  test "sends what was deleted" do
    with_vault do |vault|
      read_vault(vault)
      first = changes
      ids = first["collections"].transform_values { |collection| collection["saved"].pluck("id") }

      edit(vault, IMAGINARIO, /^\| 04\/01.*\n/, "")
      vault.join("Notes", SERRA).delete
      read_vault(vault)
      deleted = changes(first)["collections"].transform_values { |collection| collection["deleted"] }

      assert_equal 1, deleted["coffees"].size
      assert_equal 2, deleted["brews"].size
      assert_empty deleted["brews"] - ids["brews"]
    end
  end

  test "sends a coffee again when what couldn't be read in its note changes" do
    with_vault do |vault|
      read_vault(vault)
      first = changes
      edit(vault, SERRA, /^\| 11\/01.*\n/, "")
      read_vault(vault)

      assert_equal [], changes(first)["collections"]["coffees"]["saved"].sole["problems"]
    end
  end

  test "starts over when the device's copy is from another database" do
    read_vault
    first = changes

    assert changes(first.merge("epoch" => "another"))["reset"]
    assert changes(first.merge("cursor" => first["cursor"] + 1))["reset"]
  end

  test "sends long histories in parts that add up to everything" do
    read_vault
    parts = []
    since = 0
    loop do
      parts << JSON.parse(ChangeFeed.new(epoch: Setting.epoch, since:, limit: 5).to_json)
      since = parts.last["cursor"]
      break unless parts.last["more"]
    end

    assert_equal 5, parts.size
    assert_equal [ 2, 6, 2, 5, 3, 6, 0, 0, 0, 0, 0, 0, 0 ], parts.map { |part| sizes(part) }.transpose.map(&:sum)
  end

  test "says that the vault can't be read, without the reason" do
    read_vault
    Source.vault.record_failure(RuntimeError.new("private/path"))

    assert changes["source"]["failing"]
    assert_no_match "private/path", response.body
  end

  private
    def changes(after = {})
      get api_v1_changes_path(epoch: after["epoch"], since: after["cursor"])
      assert_response :success
      response.parsed_body
    end

    def sizes(feed) = feed["collections"].values.map { |collection| collection["saved"].size }

    def edit(vault, name, from, to)
      file = vault.join("Notes", name)
      file.write(file.read.sub(from, to))
    end
end
