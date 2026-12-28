# Holds a request until there is news, so nobody has to ask all the time.
module Waiting
  EVERY = 0.15

  # Returns the first answer that isn't blank, or the last one when time is up.
  def self.for(seconds)
    limit = clock + seconds
    loop do
      answer = ActiveRecord::Base.uncached { yield }
      return answer if answer.present? || clock >= limit

      sleep EVERY
    end
  end

  def self.clock = Process.clock_gettime(Process::CLOCK_MONOTONIC)
end
