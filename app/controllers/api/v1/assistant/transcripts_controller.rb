# What was understood of a voice of his. Empty when nothing was.
class Api::V1::Assistant::TranscriptsController < Api::V1::Assistant::BaseController
  def update
    Attachment.recorded.find(params[:id]).transcribe(params[:text])
    head :no_content
  end
end
