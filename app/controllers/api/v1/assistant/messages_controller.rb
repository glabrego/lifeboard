class Api::V1::Assistant::MessagesController < Api::V1::Assistant::BaseController
  def create
    message = Message.transaction do
      channel.messages.create!(author: "assistant", text: params[:text].to_s, state:, quiet: params[:quiet] == true, sent_at: Time.current).tap do |created|
        created.ask(**question) if params[:question]
      end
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
