# Something Lifeboard reads data from, or its backup, and when that last worked.
class Source < ApplicationRecord
  def self.vault = find_or_create_by!(name: "vault")
  def self.google = find_or_create_by!(name: "google")
  def self.weather = find_or_create_by!(name: "weather")
  def self.backup = find_or_create_by!(name: "backup")

  def record_success = update!(read_at: Time.current, failed_at: nil, error: nil)
  def record_failure(error) = update!(failed_at: Time.current, error: "#{error.class}: #{error.message}".truncate(300))
  def failing? = failed_at.present?
end
