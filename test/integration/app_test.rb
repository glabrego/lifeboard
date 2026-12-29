require "test_helper"

class AppTest < ActionDispatch::IntegrationTest
  test "every address of the front end gets the same page, with its security headers" do
    [ "/", "/cafes", "/cafes/1", "/treinos", "/treinos/1", "/tarefas", "/calendario", "/compromissos/1" ].each do |path|
      get path
      assert_response :success
      assert_equal "text/html; charset=utf-8", response.content_type
      assert_includes response.headers["content-security-policy"], "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:;"
      assert_equal "no-cache", response.headers["cache-control"]
    end
  end

  test "missing files and API addresses aren't answered with the front end" do
    get "/assets/missing.js"
    assert_response :not_found

    get "/api/v1/missing"
    assert_response :not_found
    assert_equal({ "error" => "not_found" }, response.parsed_body)
  end
end
