class Api::V1::Assistant::MessagesController < Api::V1::Assistant::BaseController
  include RefusesFiles

  def create
    message = Message.transaction do
      channel = Channel.addressed(params.expect(:channel)).receiver
      attachments = Attachment.to_send(params[:attachments])
      created = channel.messages.new(author: "assistant", text: params[:text].to_s, state:, sent_at: Time.current, attachments:, **marks)
      next created.previous.add(attachments) if asked.empty? && created.more_photos?

      created.quiet = params[:quiet] == true || (asked.empty? && created.goes_with_the_last?)
      created.save!
      created.ask(asked) if asked.any?
      created
    end
    # Without buttons, the assistant says that it is waiting for him.
    asked.any? || params[:waiting] == true ? NotifyJob.soon(message.channel, message) : news(message.channel)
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
    def written = @written ||= Message.where(author: "assistant").find(params[:id])
    def state = ActiveModel::Type::Boolean.new.cast(params[:writing]) ? "writing" : "done"

    # Without buttons, the assistant says that it is waiting for him.
    def marks = { reminder: params[:reminder] == true, permission: params[:permission] == true, asking: params[:waiting] == true }

    # Suggestions, or one question whose text is the message.
    def asked
      @asked ||= if params[:questions].present?
        params.expect(questions: [ [ :key, :text, options: [ %i[ label value style ] ] ] ]).map { |question| buttons(question, text: question.require(:text)) }
      else
        [ (buttons(params.expect(question: [ :key, options: [ %i[ label value style ] ] ])) if params[:question]) ].compact
      end
    end

    def buttons(question, **more)
      { key: question.require(:key), options: question.require(:options).map { |option| option.to_h.symbolize_keys }, **more }
    end
end
