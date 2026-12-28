# Says why a file, or a message with files, wasn't taken.
module RefusesFiles
  extend ActiveSupport::Concern

  STATUSES = { "too_large" => :content_too_large, "no_space" => :insufficient_storage, "sent" => :conflict }.freeze

  included do
    rescue_from(Attachment::Refused) { |refused| render json: { error: refused.code }, status: STATUSES.fetch(refused.code, :unprocessable_content) }
  end
end
