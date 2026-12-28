class Api::V1::ChannelsController < Api::BaseController
  include OwnerOnly

  before_action :find_channel

  def reading
    @channel.update!(read_at: Time.current)
    head :no_content
  end

  # Asks the assistant to stop what it is doing in this channel.
  def stop
    @channel.update_columns(stop_requested_at: Time.current)
    head :no_content
  end

  private
    def find_channel = (@channel = Channel.find_by(id: params[:id])) || not_found
end
