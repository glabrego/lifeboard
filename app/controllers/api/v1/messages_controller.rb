class Api::V1::MessagesController < Api::BaseController
  include OwnerOnly
  include RefusesFiles

  rescue_from(ActiveRecord::RecordInvalid) { render json: { error: "invalid" }, status: :unprocessable_content }

  def create
    channel = Channel.find_by(id: params[:channel_id]) or return not_found
    key = params[:key].to_s
    raise Attachment::Refused, "invalid" if key.blank?

    # Only one at a time gets here, so the same message sent twice at once is found.
    message = Message.transaction do
      Message.find_by(device_key: key) || channel.messages.create!(
        author: "owner", text: params[:text].to_s.strip, state: "waiting", sent_at: Time.current, device_key: key,
        attachments: Attachment.to_send(params[:attachments])
      )
    end
    render json: { id: message.id }, status: :created
  end
end
