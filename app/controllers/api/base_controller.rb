class Api::BaseController < ApplicationController
  # The device keeps its own copy, so no HTTP cache should.
  after_action { response.headers["cache-control"] = "no-store" }

  def not_found
    render json: { error: "not_found" }, status: :not_found
  end
end
