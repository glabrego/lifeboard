namespace :chat do
  desc "Create a channel, or change its name: bin/rails \"chat:channel[notes,Notes]\""
  task :channel, %i[ key name ] => :environment do |_, arguments|
    channel = Channel.add(arguments.key, arguments.name)
    puts "#{channel.position}. #{channel.name} (#{channel.key})"
  rescue ActiveRecord::RecordInvalid => error
    abort error.message
  end

  desc "Write a new key for the assistant to a file, which replaces the current one"
  task :access, %i[ file ] => :environment do |_, arguments|
    File.open(arguments.file, "w", 0o600) { |file| file.write(AssistantAccess.issue) }
    File.chmod(0o600, arguments.file)
    puts "New key saved. The previous one doesn't work anymore."
  end
end
