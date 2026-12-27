class ApplicationController < ActionController::Base
  allow_browser versions: :modern
  before_action { @vault = Source.vault }
  # The service worker decides what is kept on the device, not the HTTP cache.
  after_action { response.headers["cache-control"] = "no-store" }
end
