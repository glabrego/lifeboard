threads_count = ENV.fetch("RAILS_MAX_THREADS", 3)
threads threads_count, threads_count

# Only the local interface: Tailscale Serve is what other devices reach.
# See docs/decisions/0003-tailscale-only-access.md
bind "tcp://127.0.0.1:#{ENV.fetch("PORT", 3000)}"

plugin :tmp_restart

# Jobs run inside the web server, in threads: one process to run and watch.
if ENV["SOLID_QUEUE_IN_PUMA"]
  plugin :solid_queue
  solid_queue_mode :async
end

pidfile ENV["PIDFILE"] if ENV["PIDFILE"]
