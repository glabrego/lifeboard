class Api::V1::MessagesController < Api::BaseController
  include OwnerOnly
  include TakesMessages

  def create
    message = take(params) { Channel.kept.find(params[:channel_id]) }
    render json: { id: message.id }, status: :created
  end
end
