# The latest change to each record that devices keep a copy of. The id is the
# position in the sequence and is never reused.
class Change < ApplicationRecord
  self.record_timestamps = false

  def self.record(record, deleted: false)
    identity = { record_type: record.class.name, record_id: record.id }
    transaction do
      where(identity).delete_all
      create!(**identity, deleted:)
    end
  end
end
