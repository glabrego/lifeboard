class Api::V1::ChannelsController < Api::BaseController
  include OwnerOnly

  before_action :find_channel

  # For every device. It isn't part of their copy, so there is no change to record.
  def update
    @channel.update_columns(notifies: params[:notifies] == true)
    head :no_content
  end

  # It counts as read when the first words of an answer show up. The message is
  # the last one that he saw to the end.
  def reading
    @channel.update!(read_at: Time.current)
    seen = @channel.messages.ended.find_by(id: params[:message_id])
    @channel.settle(seen.id) if seen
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
