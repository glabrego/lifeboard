# What came of the spoken version of an answer. The file is sent before this.
class Api::V1::Assistant::SpeechesController < Api::V1::Assistant::BaseController
  include RefusesFiles

  def update
    message = Message.where(author: "assistant").find(params[:message_id])
    params[:failed] == true ? message.fail_speech : message.take_voice(params.expect(:attachment))
    head :no_content
  end
end
