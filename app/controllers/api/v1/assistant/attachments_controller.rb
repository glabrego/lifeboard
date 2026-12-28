# The files that the assistant sends, and the originals of what he sent.
class Api::V1::Assistant::AttachmentsController < Api::V1::Assistant::BaseController
  include RefusesFiles
  include TakesFiles
  include SendsOriginals

  def show = send_original(Attachment.find(params[:id]))
end
