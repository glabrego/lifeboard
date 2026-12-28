module Vault
  # One at a time, in any thread or process: reading the tasks into the database
  # and changing them in the notes. The lock is on the folder of the vault, so
  # nothing is created in it.
  module Lock
    WAIT = 10

    def self.hold(vault, wait: WAIT)
      File.open(vault) do |folder|
        limit = now + wait
        until folder.flock(File::LOCK_EX | File::LOCK_NB)
          raise Reader::Unavailable, "the vault is in use" if now > limit
          sleep 0.05
        end
        yield
      end
    end

    def self.now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    private_class_method :now
  end
end
