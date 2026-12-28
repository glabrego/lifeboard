# Serves the front end for any address that isn't a file or the API.
class AppController < ApplicationController
  # Everything Lifeboard loads comes from its own server, or is a photo that he has
  # just chosen on the device.
  CONTENT_SECURITY_POLICY = {
    "default-src" => "'self'", "img-src" => "'self' data: blob:", "object-src" => "'none'", "base-uri" => "'none'",
    "form-action" => "'self'", "frame-ancestors" => "'none'"
  }.map { |directive| directive.join(" ") }.join("; ").freeze

  def show
    index = Rails.public_path.join("index.html")
    return render plain: "The front end isn't built. Run: npm run build", status: :service_unavailable unless index.file?

    response.headers["content-security-policy"] = CONTENT_SECURITY_POLICY
    response.headers["cache-control"] = "no-cache"
    render body: index.read, content_type: "text/html"
  end
end
