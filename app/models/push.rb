# Notifications in the way every browser takes them, without a library for it.
# See docs/decisions/0024-notifications.md
module Push
  # The message never has the address of the device. It ends up in the log.
  class Failed < StandardError; end
end
