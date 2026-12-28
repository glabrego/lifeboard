# Open conversations and the assistant hold a request while they wait for news.
threads_count = ENV.fetch("RAILS_MAX_THREADS", 12)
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

# The body of a request goes to a temporary file before the application sees it.
# This is above the limit for a file, so that who sends a larger one is told why.
http_content_length_limit 200 * 1024 * 1024

# In seconds. Requests that only wait for news don't hold a restart.
force_shutdown_after 3
