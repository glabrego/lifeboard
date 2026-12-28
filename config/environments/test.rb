# The test environment is used exclusively to run your application's
# test suite. You never need to work with it otherwise. Remember that
# your test database is "scratch space" for the test suite and is wiped
# and recreated between test runs. Don't rely on the data there!

Rails.application.configure do
  config.paths["public"] = "test/fixtures/dist"
  config.x.images_path = Rails.root.join("tmp/test/images")
  config.x.files_path = Rails.root.join("tmp/test/files")
  config.x.work_area = "Trabalho"
  config.x.owner = "dona@example.com"
  # Nobody answers there, so tests never ask the real one.
  config.x.weather.places_url = config.x.weather.forecast_url = "http://127.0.0.1:9"

  # Made-up keys: only production has something to protect.
  config.active_record.encryption.primary_key = "made-up primary key"
  config.active_record.encryption.deterministic_key = "made-up deterministic key"
  config.active_record.encryption.key_derivation_salt = "made-up salt"
  config.x.backup_key = "12" * 32

  # Settings specified here will take precedence over those in config/application.rb.

  # While tests run files are not watched, reloading is not necessary.
  config.enable_reloading = false

  # Eager loading loads your entire application. When running a single test locally,
  # this is usually not necessary, and can slow down your test suite. However, it's
  # recommended that you enable it in continuous integration systems to ensure eager
  # loading is working properly before deploying your code.
  config.eager_load = ENV["CI"].present?

  # Show full error reports.
  config.consider_all_requests_local = true
  config.cache_store = :null_store

  # Render exception templates for rescuable exceptions and raise for other exceptions.
  config.action_dispatch.show_exceptions = :rescuable

  # Disable request forgery protection in test environment.
  config.action_controller.allow_forgery_protection = false

  # Print deprecation notices to the stderr.
  config.active_support.deprecation = :stderr

  # Raises error for missing translations.
  # config.i18n.raise_on_missing_translations = true

  # Annotate rendered view with file names.
  # config.action_view.annotate_rendered_view_with_filenames = true

  # Raise error when a before_action's only/except options reference missing actions.
  config.action_controller.raise_on_missing_callback_actions = true
end
