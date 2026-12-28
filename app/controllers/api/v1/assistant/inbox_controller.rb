# What he wrote, answered, or asked to stop or to hear. Everything is sent again until the
# assistant confirms that it arrived.
class Api::V1::Assistant::InboxController < Api::V1::Assistant::BaseController
  LONGEST_WAIT = 25

  def show
    @access.seen
    news = Waiting.for(params[:wait].to_i.clamp(0, LONGEST_WAIT)) { pending.compact_blank }
    render json: { messages: [], answers: [], stops: [], speeches: [], **news }
  end

  # When the assistant starts, or finds Lifeboard again.
  def create
    @access.start_over(**params.permit(running: [], speeches: []).to_h.symbolize_keys)
    render json: { channels: Channel.order(:position).map { |channel| { key: channel.key, name: channel.name } } }
  end

  def update
    Message.waiting.where(id: params[:messages]).find_each { |message| message.update!(state: "delivered") }
    Question.to_deliver.where(key: params[:answers]).update_all(delivered_at: Time.current)
    params.fetch(:stops, []).each do |stop|
      Channel.where(key: stop[:channel], stop_requested_at: ..Time.zone.parse(stop[:at])).update_all(stop_requested_at: nil)
    end
    Message.to_speak.where(id: params[:speeches]).find_each(&:start_speech)
    head :no_content
  end

  private
    def pending
      {
        messages: Message.waiting.includes(:channel, :attachments).map { |message|
          { id: message.id, channel: message.channel.key, name: message.channel.name, text: message.text,
            attachments: message.attachments.map { |file| { id: file.id, kind: file.kind, name: file.name, type: file.content_type, bytes: file.bytes } } }
        },
        answers: Question.to_deliver.includes(:options, message: :channel).map { |question|
          { key: question.key, channel: question.message.channel.key, value: question.options.find(&:chosen).value }
        },
        stops: Channel.where.not(stop_requested_at: nil).map { |channel| { channel: channel.key, at: channel.stop_requested_at.iso8601(6) } },
        speeches: Message.to_speak.includes(:channel).map { |message| { id: message.id, channel: message.channel.key, text: message.text_to_speak } }
      }
    end
end
