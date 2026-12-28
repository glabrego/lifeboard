require_relative "boot"

require "rails"
require "active_model/railtie"
require "active_job/railtie"
require "active_record/railtie"
require "action_controller/railtie"
require "rails/test_unit/railtie"

require_relative "../lib/lifeboard/paths"
require_relative "../lib/lifeboard/root_key"
require_relative "../lib/lifeboard/sealed"

Bundler.require(*Rails.groups)

module Lifeboard
  class Application < Rails::Application
    config.load_defaults 8.1
    config.api_only = true
    config.autoload_lib(ignore: %w[assets tasks lifeboard])

    config.time_zone = "America/Sao_Paulo"

    # Outside production, the vault is a folder of made-up notes.
    config.x.vault_path = Pathname(ENV.fetch("LIFEBOARD_VAULT_PATH") { root.join("test/fixtures/vault").to_s })

    # The area whose tasks are left out on days off. Without it, none are.
    config.x.work_area = ENV["LIFEBOARD_WORK_AREA"].presence

    # The Tailscale login that can change things. Without it, nobody can.
    config.x.owner = ENV["LIFEBOARD_OWNER"].presence

    # Tests use a made-up Google, at another address.
    google = ENV["LIFEBOARD_GOOGLE_URL"].presence
    config.x.google.authorize_url = "#{google || "https://accounts.google.com"}/o/oauth2/v2/auth"
    config.x.google.token_url = "#{google || "https://oauth2.googleapis.com"}/token"
    config.x.google.revoke_url = "#{google || "https://oauth2.googleapis.com"}/revoke"
    config.x.google.calendar_url = "#{google || "https://www.googleapis.com"}/calendar/v3"

    # So does the weather.
    weather = ENV["LIFEBOARD_WEATHER_URL"].presence
    config.x.weather.places_url = "#{weather || "https://geocoding-api.open-meteo.com"}/v1/search"
    config.x.weather.forecast_url = "#{weather || "https://api.open-meteo.com"}/v1/forecast"

    # And the services that take notifications to the devices. They ask for an
    # address of who sends them.
    config.x.push.url = ENV["LIFEBOARD_PUSH_URL"].presence
    config.x.push.contact = "https://#{ENV.fetch("LIFEBOARD_HOSTS", "lifeboard.example.com").split(",").first.strip}"

    # Smaller copies of the images in the vault. They can always be made again.
    config.x.images_path = root.join("storage/images")

    # Photos and files of the conversations. They aren't anywhere else.
    config.x.files_path = root.join("storage/files")

    # Where the daily copy of the database goes. Without it, there is none.
    config.x.backup_path = ENV["LIFEBOARD_BACKUP_DIR"].presence

    # Where notes are prepared before they replace the ones in the vault.
    config.x.drafts_path = root.join("tmp/drafts")

    # The first copy of the data has years of text. Images are already compressed,
    # and what can be asked in parts can't change size on the way.
    config.middleware.insert_before 0, Rack::Deflater,
      if: ->(_, _, headers, _) { !headers["accept-ranges"] },
      include: %w[ application/json text/html text/css text/javascript application/javascript ]

    # The front end is built into dist by Vite. "/" goes through AppController,
    # which adds the security headers. See docs/decisions/0011 and 0012.
    config.paths["public"] = "dist"
    config.public_file_server.index_name = "not-served"
    config.public_file_server.headers = { "cache-control" => "no-cache" }
  end
end
