require "active_support/core_ext/integer/time"

Rails.application.configure do
  Lifeboard::Paths.ensure_outside!(Lifeboard::Paths.data_dir, project: Rails.root)

  config.secret_key_base = Lifeboard::RootKey.derive("secret_key_base")
  config.active_record.encryption.primary_key = Lifeboard::RootKey.derive("active_record_primary_key")
  config.active_record.encryption.deterministic_key = Lifeboard::RootKey.derive("active_record_deterministic_key")
  config.active_record.encryption.key_derivation_salt = Lifeboard::RootKey.derive("active_record_salt")

  config.x.vault_path = Pathname(ENV.fetch("LIFEBOARD_VAULT_PATH"))
  config.hosts = ENV.fetch("LIFEBOARD_HOSTS").split(",").map(&:strip)
  config.host_authorization = { exclude: ->(request) { request.path == "/up" } }

  config.active_job.queue_adapter = :solid_queue
  config.solid_queue.connects_to = { database: { writing: :queue } }

  # Settings specified here will take precedence over those in config/application.rb.

  # Code is not reloaded between requests.
  config.enable_reloading = false

  # Eager load code on boot for better performance and memory savings (ignored by Rake tasks).
  config.eager_load = true

  # Full error reports are disabled.
  config.consider_all_requests_local = false

  # Turn on fragment caching in view templates.
  config.action_controller.perform_caching = true

  # Cache assets for far-future expiry since they are all digest stamped.
  config.public_file_server.headers = { "cache-control" => "public, max-age=#{1.year.to_i}" }

  # Enable serving of images, stylesheets, and JavaScripts from an asset server.
  # config.asset_host = "http://assets.example.com"

  # Assume all access to the app is happening through a SSL-terminating reverse proxy.
  config.assume_ssl = true

  # Force all access to the app over SSL, use Strict-Transport-Security, and use secure cookies.
  config.force_ssl = true

  # Skip http-to-https redirect for the default health check endpoint.
  # config.ssl_options = { redirect: { exclude: ->(request) { request.path == "/up" } } }

  # Log to STDOUT with the current request id as a default log tag.
  config.log_tags = [ :request_id ]
  config.logger   = ActiveSupport::TaggedLogging.logger(STDOUT)

  # Change to "debug" to log everything (including potentially personally-identifiable information!).
  config.log_level = ENV.fetch("RAILS_LOG_LEVEL", "info")

  # Prevent health checks from clogging up the logs.
  config.silence_healthcheck_path = "/up"

  # Don't log any deprecations.
  config.active_support.report_deprecations = false



  # Enable locale fallbacks for I18n (makes lookups for any locale fall back to
  # the I18n.default_locale when a translation cannot be found).
  config.i18n.fallbacks = true

  # Do not dump schema after migrations.
  config.active_record.dump_schema_after_migration = false

  # Only use :id for inspections in production.
  config.active_record.attributes_for_inspect = [ :id ]
end
