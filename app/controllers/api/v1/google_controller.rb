# The connection to Google Calendar, in the settings. It never sends what was
# saved, only whether it is there.
class Api::V1::GoogleController < Api::BaseController
  include OwnerOnly

  rescue_from(Google::Error) { |error| render json: { error: error.code }, status: :unprocessable_content }

  def show = render(json: settings)

  def update
    client = params.permit(:client_id, :client_secret).to_h.transform_values { |value| value.to_s.strip }.symbolize_keys
    raise Google::Error, "missing_client" unless client.size == 2 && client.values.all?(&:present?)

    account.replace_client(**client)
    render json: settings
  end

  def destroy
    Google::Client.new(account).revoke if account.connected?
    account.disconnect
    render json: settings
  end

  # Answers with the address in Google where he gives the permission.
  def authorize
    raise Google::Error, "missing_client" unless account.client?

    render json: { url: authorization.start }
  end

  # Google sends him back here, and he goes back to the settings.
  def callback
    authorization.finish(**%i[ state code error ].index_with { |name| params[name].to_s })
    read_again
    back_to_settings "connected"
  rescue Google::Error => error
    back_to_settings error.code
  end

  # Without waiting for the next scheduled time.
  def read
    read_again
    render json: settings
  end

  private
    def account = @account ||= GoogleAccount.current
    def authorization = Google::Authorization.new(account, redirect_uri: "#{request.base_url}/api/v1/google/callback")

    # Only the path, so it works at whatever address he is using.
    def back_to_settings(outcome) = head(:found, location: "/aparelho?google=#{outcome}")

    # Without the tokens, everything is read, including the list of calendars.
    def read_again
      Calendar.find_each { |calendar| calendar.keep_place(nil) }
      Source.google.update!(failed_at: nil, error: nil)
      ReadGoogleJob.perform_later
    end

    def settings
      source = Source.google
      {
        client_id: account.client_id.present?, client_secret: account.client_secret.present?, connected: account.connected?,
        redirect_uri: "#{request.base_url}/api/v1/google/callback",
        read_at: source.read_at&.iso8601, problem: source.error&.split(": ")&.last,
        calendars: Calendar.order(:id).map { |calendar| { **calendar.to_device, followed: calendar.followed } },
        reading: account.connected? && !source.failing? && (source.read_at.nil? || Calendar.followed.exists?(sync_token: nil))
      }
    end
end
