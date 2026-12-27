class Api::BaseController < ApplicationController
  after_action :forbid_caching

  def not_found
    render json: { error: "not_found" }, status: :not_found
  end

  private
    # The device keeps its own copy, so no HTTP cache should.
    def forbid_caching = response.headers["cache-control"] = "no-store"
end
