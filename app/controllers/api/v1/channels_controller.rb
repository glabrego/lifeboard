class Api::V1::ChannelsController < Api::BaseController
  include OwnerOnly
  include TakesMessages

  rescue_from(Channel::Main) { render json: { error: "main_channel" }, status: :unprocessable_content }

  before_action :find_channel, only: %i[ update reading stop ]

  # A temporary conversation comes with its first message, so there is never an empty one.
  def create
    if params[:kind] == "temporary"
      message = take(params.expect(message: [ :text, :key, attachments: [] ])) { |text, files| Channel.start_temporary(text, files) }
      render json: { id: message.channel_id, message_id: message.id }, status: :created
    else
      # Any other kind is refused by the channel.
      channel = Channel.open(params.expect(:key), kind: params[:kind], **written)
      render json: { id: channel.id }, status: :created
    end
  end

  # Only what was sent changes. Notifications are for every device and aren't part of
  # their copy, so there is no change to record.
  def update
    @channel.update!(written)
    @channel.update_columns(notifies: params[:notifies] == true) if params.key?(:notifies)
    head :no_content
  end

  # Nothing to do when it is already gone.
  def destroy
    Channel.transaction { Channel.kept.find_by(id: params[:id])&.remove }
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
    def find_channel = @channel = Channel.kept.find(params[:id])
    def written = params.permit(:name, :instructions).to_h.symbolize_keys
end
