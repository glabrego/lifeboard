# The photos and files that he sends, before and after they are in a message.
class Api::V1::AttachmentsController < Api::BaseController
  include OwnerOnly
  include RefusesFiles
  include TakesFiles
  include SendsOriginals

  def original = send_original(Attachment.find_by(id: params[:id]))

  # He changed his mind before sending.
  def destroy
    attachment = Attachment.find_by(device_key: params[:key])
    raise Attachment::Refused, "sent" if attachment && !attachment.discard

    head :no_content
  rescue ActiveRecord::RecordNotFound
    # Asked twice at the same time.
    head :no_content
  end
end
