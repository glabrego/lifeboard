class Api::V1::Assistant::ChannelsController < Api::V1::Assistant::BaseController
  # Repeated every few seconds, and only a change matters to the devices.
  def update
    Channel.find_by!(key: params[:key]).update!(working: params[:working] == true)
    head :no_content
  end
end
