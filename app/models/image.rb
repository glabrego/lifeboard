require "open3"

# A smaller copy of an image in the vault, light enough for every device to
# keep all of them. The name of the file comes from the content, so a copy
# never changes: a new image gets a new name.
class Image < ApplicationRecord
  # Raise it when the conversion changes.
  VERSION = 1
  WIDTH = 960
  DIGEST = /\h{32}/

  has_many :card_images, class_name: "LogCardImage", dependent: :destroy

  # Entries that show it have to be sent again.
  after_update if: :saved_change_to_digest? do
    LogEntry.where(id: LogCard.where(id: card_images.select(:log_card_id)).select(:log_entry_id)).each { |entry| Change.record(entry) }
  end

  # The smaller copy, or nothing if it is gone.
  def content
    self.class.file(digest).binread
  rescue Errno::ENOENT
    nil
  end

  class << self
    # Changes whenever the file does.
    def stamp(file)
      stat = file.stat
      [ VERSION, stat.size, stat.mtime.to_r ].join("-")
    end

    # Returns nothing when the file isn't a readable image, for example while
    # it is still being synced.
    def import(file, path:)
      image = find_or_initialize_by(path:)
      stamp = stamp(file)
      return image if image.stamp == stamp && file(image.digest).exist?

      content = file.binread
      digest = Digest::SHA256.hexdigest("#{VERSION}\n#{content}").first(32)
      width, height = convert(content, to: file(digest))
      image.tap { image.update!(stamp:, digest:, width:, height:) } if width
    end

    def file(digest) = Rails.configuration.x.images_path.join("#{digest}.webp")

    def delete_unused
      where.missing(:card_images).delete_all
      used = pluck(:digest).to_set
      Rails.configuration.x.images_path.glob("*.webp").each do |file|
        file.delete unless used.include?(file.basename(".webp").to_s)
      end
    end

    private
      def convert(content, to:)
        to.dirname.mkpath
        partial = to.sub_ext(".partial")
        size, error, status = Open3.capture3(
          "magick", "-", "-auto-orient", "-resize", "#{WIDTH}x>", "-strip", "-quality", "75",
          "-format", "%w %h", "-write", "info:-", "webp:#{partial}", stdin_data: content, binmode: true
        )
        if status.success?
          partial.rename(to)
          size.split.map(&:to_i)
        else
          logger.warn "Image not converted: #{error.lines.first}"
          nil
        end
      end
  end
end
