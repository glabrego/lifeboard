ENV["RAILS_ENV"] ||= "test"
require_relative "../config/environment"
require "rails/test_help"
require "tmpdir"

module VaultHelper
  DIARIES = Rails.root.join("test/fixtures/vault/Notes")
  IMAGINARIO = "2030-01-02_08-00_diario-extracao-cafe-imaginario.md"
  SERRA = "2030-01-10_08-00_diario-extracao-serra-de-papel.md"

  # A copy of the made-up vault that a test can change.
  def with_vault
    Dir.mktmpdir do |dir|
      FileUtils.cp_r(Rails.root.join("test/fixtures/vault/."), dir)
      yield Pathname(dir)
    end
  end

  def read_vault(path = Rails.root.join("test/fixtures/vault"))
    Vault::Reader.new(path).read.tap { Source.vault.record_success }
  end
end

class ActiveSupport::TestCase
  include VaultHelper
end

class ActionDispatch::IntegrationTest
  # What a request has when the owner uses Lifeboard's own pages.
  OWNER = { "Tailscale-User-Login" => "dona@example.com", "X-Lifeboard" => "1" }.freeze
end
