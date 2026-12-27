require_relative "boot"

require "rails"
require "active_model/railtie"
require "active_job/railtie"
require "active_record/railtie"
require "action_controller/railtie"
require "action_view/railtie"
require "rails/test_unit/railtie"

require_relative "../lib/lifeboard/paths"
require_relative "../lib/lifeboard/root_key"

Bundler.require(*Rails.groups)

module Lifeboard
  class Application < Rails::Application
    config.load_defaults 8.1
    config.autoload_lib(ignore: %w[assets tasks lifeboard])

    config.time_zone = "America/Sao_Paulo"
    config.i18n.default_locale = :"pt-BR"
    config.i18n.available_locales = [ :"pt-BR", :en ]

    # Outside production, the vault is a folder of made-up notes.
    config.x.vault_path = Pathname(ENV.fetch("LIFEBOARD_VAULT_PATH") { root.join("test/fixtures/vault").to_s })

    # Changes whenever the code that renders pages changes, so devices know
    # their offline copy is from an older version.
    config.x.build = Digest::SHA256.hexdigest(
      Dir[root.join("{app,config,lib}/**/*.{rb,erb,js,css,yml}")].sort.map { |file| File.read(file) }.join
    ).first(12)
  end
end
