class Api::V1::Assistant::MessagesController < Api::V1::Assistant::BaseController
  include RefusesFiles

  def create
    message = Message.transaction do
      attachments = Attachment.to_send(params[:attachments])
      created = channel.messages.new(author: "assistant", text: params[:text].to_s, state:, sent_at: Time.current, attachments:)
      next created.previous.add(attachments) if !params[:question] && created.more_photos?

      created.quiet = params[:quiet] == true || created.goes_with_the_last?
      created.save!
      created.ask(**question) if params[:question]
      created
    end
    # Without buttons, the assistant says that it is waiting for him.
    message.question || params[:waiting] == true ? NotifyJob.soon(message.channel, message) : news(message.channel)
    render json: { id: message.id }, status: :created
  end

  def update
    written.update!(text: params[:text].to_s, state:)
    news(written.channel)
    head :no_content
  end

  def destroy
    written.destroy!
    head :no_content
  end

  private
    def channel = Channel.find_by!(key: params.expect(:channel))
    def written = @written ||= Message.where(author: "assistant").find(params[:id])
    def state = ActiveModel::Type::Boolean.new.cast(params[:writing]) ? "writing" : "done"

    def question
      asked = params.expect(question: [ :key, options: [ %i[ label value style ] ] ])
      { key: asked.require(:key), options: asked.require(:options).map { |option| option.to_h.symbolize_keys } }
    end
end
