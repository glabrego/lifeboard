# Be sure to restart your server when you modify this file.

# Configure parameters to be partially matched (e.g. passw matches password) and filtered from the log file.
# Use this to limit dissemination of sensitive information.
# See the ActiveSupport::ParameterFilter documentation for supported notations and behaviors.
Rails.application.config.filter_parameters += [
  :passw, :email, :secret, :token, :_key, :crypt, :salt, :certificate, :otp, :ssn, :cvv, :cvc,
  # Signing in to Google, and what is written about events.
  :client_id, :verifier, /\Acode\z/, /\Astate\z/, :title, :location, :note, :starts_at, :ends_at,
  # Conversations, and the devices that get notifications.
  /\Atext\z/, /\Atranscript\z/, /\Alabel\z/, /\Aresult\z/, /\Ainstructions\z/, :endpoint, :p256dh, /\Aauth\z/,
  # The names of files.
  /\Aname\z/
]
