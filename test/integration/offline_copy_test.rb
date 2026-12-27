require "test_helper"

class OfflineCopyTest < ActionDispatch::IntegrationTest
  setup { read_vault }

  test "lists every page and asset, and all of them exist" do
    copy = offline_copy
    everything = Rails.application.routes.routes.filter_map { |route| route.defaults[:controller] }.uniq

    assert_equal %w[ coffees devices home offline_copies rails/health rails/pwa ], everything.sort,
                 "A new screen has to be part of OfflineCopy before it is listed here"
    assert_equal 3 + Coffee.count, copy["pages"].size

    copy["pages"].each_key { |path| get(path) && assert_response(:success, path) }
    assert_includes copy["assets"].join(" "), "newsreader"
  end

  test "every asset a page uses is in the copy" do
    copy = offline_copy
    copy["pages"].each_key do |path|
      get path
      used = css_select("link[href], script[src]").map { |element| element["href"] || element["src"] }
      assert_empty used - copy["assets"], path
    end
  end

  test "only the pages whose data changed get a new digest" do
    before = offline_copy["pages"]
    coffee = Coffee.first
    travel(1.minute) { coffee.touch }
    after = offline_copy["pages"]

    changed = after.reject { |path, digest| before[path] == digest }.keys
    assert_equal [ root_path, coffees_path, coffee_path(coffee) ].sort, changed.sort
  end

  test "home changes with the day" do
    before = offline_copy["pages"]
    travel 1.day
    assert_equal [ root_path ], offline_copy["pages"].reject { |path, digest| before[path] == digest }.keys
  end

  private
    def offline_copy
      get offline_copy_path
      response.parsed_body
    end
end
