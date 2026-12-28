class Api::V1::Assistant::ChannelsController < Api::V1::Assistant::BaseController
  # Repeated every few seconds, and only a change matters to the devices.
  # The end of a turn that he stopped comes with "stopped".
  def update
    channel = Channel.find_by!(key: params[:key])
    channel.update!(working: params[:working] == true)
    channel.speak_answer if channel.saved_change_to_working?(from: true, to: false) && params[:stopped] != true
    news(channel)
    head :no_content
  end
end
