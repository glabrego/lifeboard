require "test_helper"

class ImagesTest < ActionDispatch::IntegrationTest
  test "sends the smaller copy, which devices can keep forever" do
    read_vault
    get "/api/v1/images/#{Image.first.digest}.webp"

    assert_response :success
    assert_equal "image/webp", response.content_type
    assert_includes response.headers["cache-control"], "immutable"
  end

  test "only sends images that are in the log" do
    [ "0" * 32, "..%2F..%2Fsecret", "padaria-de-papel-gmaps" ].each do |name|
      get "/api/v1/images/#{name}.webp"
      assert_response :not_found
    end
  end
end
