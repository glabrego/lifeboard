# What he wrote, answered, or asked to stop, to hear or to forget. Everything is sent again
# until the assistant confirms that it arrived.
class Api::V1::Assistant::InboxController < Api::V1::Assistant::BaseController
  LONGEST_WAIT = 25

  def show
    last_seen = @access.seen_at
    @access.seen
    news = nil
    Waiting.for(params[:wait].to_i.clamp(0, LONGEST_WAIT)) do
      # Only what was deleted since the last time ends the wait. An older plugin never says that
      # it has forgotten something, and would ask again without a pause.
      deleted = Channel.to_forget.exists?(deleted_at: last_seen..)
      news = pending
      deleted || news.except(:forgotten).compact_blank
    end
    render json: news
  end

  # When the assistant starts, or finds Lifeboard again.
  def create
    @access.start_over(**params.permit(running: [], speeches: []).to_h.symbolize_keys)
    render json: { channels: Channel.kept.order(:position).map { |channel| { key: channel.key, name: channel.name } } }
  end

  def update
    Message.waiting.where(id: params[:messages]).find_each { |message| message.update!(state: "delivered") }
    Question.to_deliver.where(key: params[:answers]).update_all(delivered_at: Time.current)
    params.fetch(:stops, []).each do |stop|
      Channel.where(key: stop[:channel], stop_requested_at: ..Time.zone.parse(stop[:at])).update_all(stop_requested_at: nil)
    end
    Message.to_speak.where(id: params[:speeches]).find_each(&:start_speech)
    Channel.to_forget.where(key: params[:forgotten]).find_each(&:forget)
    head :no_content
  end

  private
    def pending
      {
        messages: Message.to_deliver(temporary: params.key?(:temporary)).map { |message|
          { id: message.id, channel: message.channel.key, name: message.channel.name, kind: message.channel.kind,
            instructions: message.channel.instructions, intent: message.intent, untitled: message.channel.untitled?, text: message.text,
            attachments: message.attachments.map { |file| { id: file.id, kind: file.kind, name: file.name, type: file.content_type, bytes: file.bytes } } }
        },
        answers: Question.to_deliver.eager_load(:options, message: :channel).map { |question|
          { key: question.key, channel: question.message.channel.key, value: question.options.find(&:chosen).value }
        },
        stops: Channel.where.not(stop_requested_at: nil).map { |channel| { channel: channel.key, at: channel.stop_requested_at.iso8601(6) } },
        speeches: Message.to_speak.includes(:channel).map { |message| { id: message.id, channel: message.channel.key, text: message.text_to_speak } },
        forgotten: Channel.to_forget.pluck(:key)
      }
    end
end
