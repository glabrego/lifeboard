# Sends a file that anyone could have made, from the same address as Lifeboard. It
# never runs there: only a few types open, and nothing in them can load or run.
module SendsOriginals
  # Without "sandbox", because browsers don't show a PDF inside it.
  CONTENT_SECURITY_POLICY = {
    "default-src" => "'none'", "img-src" => "'self'", "media-src" => "'self'", "object-src" => "'self'",
    "style-src" => "'unsafe-inline'", "frame-ancestors" => "'self'"
  }.map { |directive| directive.join(" ") }.join("; ").freeze

  private
    def send_original(attachment)
      return not_found unless attachment&.original&.file?

      disposition = attachment.opens? && params[:download].blank? ? "inline" : "attachment"
      # It also answers with only a part, without which Safari doesn't play videos.
      status, headers, body = Rack::Files.new(nil,
        "content-type" => attachment.content_type, "accept-ranges" => "bytes", "x-content-type-options" => "nosniff",
        "content-security-policy" => CONTENT_SECURITY_POLICY,
        "content-disposition" => ActionDispatch::Http::ContentDisposition.format(disposition:, filename: attachment.name)
      ).serving(request, attachment.original.to_s)
      # With "x-cascade", a part that doesn't exist would look for another route.
      response.headers.merge!(headers.except("x-cascade"))
      self.status = status
      self.response_body = body
    end
end
