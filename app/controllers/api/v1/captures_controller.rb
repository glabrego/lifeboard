# What he captures to become a task or an event. The assistant makes it.
class Api::V1::CapturesController < Api::BaseController
  include OwnerOnly
  include TakesMessages

  def create
    message = take(params, intent: params.expect(:intent)) { Channel.for_captures }
    render json: { id: message.id, channel_id: message.channel_id }, status: :created
  end
end
