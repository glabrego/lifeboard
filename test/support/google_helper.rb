require_relative "fake_google"

# Points Lifeboard to a made-up Google with one calendar of each kind.
module GoogleHelper
  PERSONAL, WORK = "dona@example.com", "dona@trabalho.example.com"
  ADDRESSES = { authorize_url: "/o/oauth2/v2/auth", token_url: "/token", revoke_url: "/revoke", calendar_url: "/calendar/v3" }.freeze

  def self.included(tests)
    tests.setup do
      @google = FakeGoogle.start
      @google.add_calendar(PERSONAL, primary: true)
      @google.add_calendar(WORK, accessRole: "freeBusyReader")
      @addresses = ADDRESSES.to_h { |name, _| [ name, Rails.configuration.x.google[name] ] }
      ADDRESSES.each { |name, path| Rails.configuration.x.google[name] = @google.url + path }
    end
    tests.teardown do
      @addresses.each { |name, address| Rails.configuration.x.google[name] = address }
      @google.stop
    end
  end

  def connect
    GoogleAccount.create!(**FakeGoogle::CLIENT, refresh_token: "made-up-refresh")
  end

  # In full, as once a day, or only what changed.
  def read_google(full: false)
    Calendar.find_each { |calendar| calendar.keep_place(nil) } if full
    Google::Reader.new.read
  end

  def personal = Calendar.find_by!(external_id: PERSONAL)
  def work = Calendar.find_by!(external_id: WORK)
  def times(...) = @google.times(...)
end
