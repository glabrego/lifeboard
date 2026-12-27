# Records that devices keep a copy of. Changes made without callbacks, such as
# update_all and delete_all, don't reach the devices.
module Synced
  extend ActiveSupport::Concern

  included do
    after_save { Change.record(self) if saved_changes? }
    after_destroy { Change.record(self, deleted: true) }
  end
end
