# Numbers read from a log entry. There is at most one of each kind per entry,
# and they are sent to the devices with it.
module Measure
  extend ActiveSupport::Concern

  included { belongs_to :log_entry }

  # The same shape in which the entry is read, to tell whether it changed.
  def content = attributes.except("id", "log_entry_id").symbolize_keys

  def to_device = content.transform_values { |value| value.is_a?(BigDecimal) ? value.to_f : value }
end
