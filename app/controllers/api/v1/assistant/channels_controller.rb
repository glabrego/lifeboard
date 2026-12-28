class Api::V1::Assistant::ChannelsController < Api::V1::Assistant::BaseController
  # Repeated every few seconds, and only a change matters to the devices.
  def update
    channel = Channel.find_by!(key: params[:key])
    channel.update!(working: params[:working] == true)
    news(channel)
    head :no_content
  end
end
