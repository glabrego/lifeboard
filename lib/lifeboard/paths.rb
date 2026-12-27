require "pathname"

module Lifeboard
  # Where real data and configuration live: outside the project folder, so Git
  # can't reach them. See docs/decisions/0006-secrets-and-personal-data.md
  module Paths
    class InsideProject < StandardError; end

    module_function

    def config_dir
      Pathname(ENV.fetch("LIFEBOARD_CONFIG_DIR") { File.join(Dir.home, ".config/lifeboard") })
    end

    def data_dir
      Pathname(ENV.fetch("LIFEBOARD_DATA_DIR") { File.join(Dir.home, ".local/share/lifeboard") })
    end

    def ensure_outside!(path, project:)
      path = resolve(path)
      project = resolve(project)
      return path unless path.to_s == project.to_s || path.to_s.start_with?("#{project}/")

      raise InsideProject, "#{path} is inside the project folder, where it could be committed. " \
                           "Set LIFEBOARD_DATA_DIR to a folder outside it."
    end

    # Follows symlinks even when the last parts of the path don't exist yet.
    def resolve(path)
      path = Pathname(path).expand_path
      return path.realpath if path.exist?

      path.root? ? path : resolve(path.dirname).join(path.basename)
    end
  end
end
