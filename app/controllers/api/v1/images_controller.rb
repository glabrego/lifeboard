# The smaller copies, of the images in the log and of the photos in the
# conversations.
class Api::V1::ImagesController < Api::BaseController
  # The address changes with the content, so a copy is good forever.
  skip_after_action :forbid_caching

  def show
    content = Image.find_by(digest: params[:digest])&.content || Attachment.find_by(digest: params[:digest])&.small_content
    return not_found unless content

    response.headers["cache-control"] = "private, max-age=31536000, immutable"
    send_data content, type: "image/webp", disposition: "inline"
  end
end
