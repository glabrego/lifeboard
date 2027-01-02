# Notifications in the way every browser takes them, and Apple for the app, without a library
# for it. See docs/decisions/0024-notifications.md and 0041-notifications-of-the-app.md
module Push
  # The message never has the address of the device. It ends up in the log.
  class Failed < StandardError; end
end
