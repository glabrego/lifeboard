require "test_helper"

class OwnerOnlyTest < ActionDispatch::IntegrationTest
  class ThingsController < Api::BaseController
    include OwnerOnly

    def show = render(json: {})
    def create = render(json: {}, status: :created)
  end

  test "the owner can see and change things" do
    assert_equal [ 200, 201 ], statuses(OWNER)
    assert_equal [ 200, 201 ], statuses(OWNER.merge("Tailscale-User-Login" => "Dona@Example.com"))
  end

  test "nobody else can, including devices without a login" do
    assert_equal [ 403, 403 ], statuses(OWNER.merge("Tailscale-User-Login" => "outra@example.com"))
    assert_equal [ 403, 403 ], statuses(OWNER.except("Tailscale-User-Login"))
  end

  test "pages of other sites can't change things" do
    assert_equal [ 200, 403 ], statuses(OWNER.except("X-Lifeboard"))
  end

  test "without an owner in the settings, nobody can" do
    owner = Rails.configuration.x.owner
    Rails.configuration.x.owner = nil
    assert_equal [ 403, 403 ], statuses(OWNER)
    assert_equal [ 403, 403 ], statuses(OWNER.merge("Tailscale-User-Login" => ""))
  ensure
    Rails.configuration.x.owner = owner
  end

  private
    def statuses(headers)
      with_routing do |routes|
        routes.draw { resource :things, only: %i[ show create ], controller: "owner_only_test/things" }
        [ get("/things", headers:), post("/things", headers:) ]
      end
    end
end
