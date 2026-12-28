# Asks for the spoken version of an answer.
class Api::V1::SpeechesController < Api::BaseController
  include OwnerOnly

  def create
    message = Message.find_by(id: params[:message_id]) or return not_found
    return render(json: { error: "invalid" }, status: :unprocessable_content) unless message.can_be_spoken?

    message.ask_for_speech
    head :no_content
  end
end
