class ReadVaultJob < ApplicationJob
  limits_concurrency to: 1, key: "vault" if respond_to?(:limits_concurrency)

  def perform
    changed = Vault::Reader.new.read
    Source.vault.record_success
    logger.info "Vault read, #{changed.size} notes changed"
  rescue SystemCallError, Vault::Reader::Unavailable => error
    # The next run tries again. Until then, pages show the last data and its age.
    Source.vault.record_failure(error)
    logger.error "Vault not read: #{error.message}"
  end
end
