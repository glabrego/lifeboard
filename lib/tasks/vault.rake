namespace :vault do
  desc "Read the vault now, without waiting for the next scheduled time"
  task read: :environment do
    ReadVaultJob.perform_now
  end
end
