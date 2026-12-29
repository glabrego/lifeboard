# Takes what he writes or records, wherever it goes.
module TakesMessages
  extend ActiveSupport::Concern
  include RefusesFiles

  included do
    rescue_from(ActiveRecord::RecordNotFound) { not_found }
    rescue_from(ActiveRecord::RecordInvalid, ActionController::ParameterMissing) { render json: { error: "invalid" }, status: :unprocessable_content }
  end

  private
    # The block answers with the channel. Only one request at a time gets here, so the
    # same message sent twice at once is found, and a channel isn't deleted meanwhile.
    def take(sent, intent: nil)
      key = sent[:key].to_s
      raise Attachment::Refused, "invalid" if key.blank?

      Message.transaction do
        Message.find_by(device_key: key) || begin
          text, attachments = sent[:text].to_s.strip, Attachment.to_send(sent[:attachments])
          yield(text, attachments).messages.create!(author: "owner", text:, state: "waiting", sent_at: Time.current, device_key: key, intent:, attachments:)
        end
      end
    end
end
