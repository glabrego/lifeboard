# Takes a file as the body of the request, from a device or from the assistant.
module TakesFiles
  extend ActiveSupport::Concern

  class_methods do
    # The body is the file, whatever its type. Otherwise a JSON file would be read
    # as parameters, all of it in memory.
    def dispatch(name, request, response)
      request.set_header("CONTENT_TYPE", "application/octet-stream")
      super
    end
  end

  def update
    known = Attachment.find_by(device_key: params[:key])
    attachment = known || Attachment::Upload.new(key: params[:key], name:, seconds:, wave: request.headers["X-Voice-Wave"], body: request.body, size: request.content_length&.to_i).save
    render json: attachment.to_device, status: known ? :ok : :created
  end

  private
    def name
      URI.decode_uri_component(request.headers["X-File-Name"].to_s)
    rescue ArgumentError
      nil
    end

    # Says that the file is a voice. What isn't a number is refused, like 0.
    def seconds = request.headers["X-Voice-Seconds"]&.then { |seconds| Integer(seconds, 10, exception: false).to_i }
end
