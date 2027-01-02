namespace :push do
  desc "Save the key of Apple for the app: bin/rails \"push:key[/path/to/AuthKey_<KEY ID>.p8,<TEAM ID>]\""
  task :key, %i[ file team ] => :environment do |_, arguments|
    key_id = File.basename(arguments.file.to_s)[/\AAuthKey_(\w+)\.p8\z/, 1] || abort("Not saved: the file has to be AuthKey_<KEY ID>.p8, as Apple gave it.")
    AppleKey.keep(pem: File.read(arguments.file), key_id:, team_id: arguments.team || ENV["LIFEBOARD_APPLE_TEAM"])
    puts "saved"
  rescue ActiveRecord::RecordInvalid => error
    # Says which part, and never what is in it.
    abort "Not saved: #{error.message}"
  rescue SystemCallError
    abort "Not saved: the file can't be read."
  end

  desc "Send a test to each device with the app, and say what Apple answers"
  task test: :environment do
    abort "There is no key of Apple. Save it with push:key." unless AppleKey.exists?
    abort "There is no device yet. Turn notifications on in the app." if AppDevice.none?
    channel = Channel.main || abort("There is no channel yet. Create one with chat:channel.")

    message = Message.new(id: 0, channel:, text: "Notificação de teste")
    AppDevice.order(:id).each.with_index(1) do |device, number|
      answer = device.send_to_apple(message, "answer").compact.join(" ")
    rescue Push::Failed => error
      answer = error.message
    ensure
      puts "#{number} (#{device.environment}): #{answer}"
    end
  end
end
