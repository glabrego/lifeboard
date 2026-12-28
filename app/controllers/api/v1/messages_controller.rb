class Api::V1::MessagesController < Api::BaseController
  include OwnerOnly

  def create
    channel = Channel.find_by(id: params[:channel_id]) or return not_found
    key = params[:key].to_s
    return render(json: { error: "invalid" }, status: :unprocessable_content) if key.blank?

    message = Message.find_by(device_key: key) ||
      channel.messages.new(author: "owner", text: params[:text].to_s.strip, state: "waiting", sent_at: Time.current, device_key: key)
    return render(json: { error: "invalid" }, status: :unprocessable_content) unless message.persisted? || message.save

    render json: { id: message.id }, status: :created
  rescue ActiveRecord::RecordNotUnique
    render json: { id: Message.find_by!(device_key: key).id }, status: :created
  end
end
