require "marcel"

# A small picture of what a helper made. It is announced with the job and arrives after it.
class JobShot < ApplicationRecord
  LARGEST = 20.megabytes
  KEY = /\A[0-9a-f]{32}\z/

  belongs_to :helper, class_name: "JobHelper", foreign_key: :job_helper_id, inverse_of: :shots

  validates :key, format: { with: KEY }, uniqueness: true

  after_destroy_commit { FileUtils.rm_f(self.class.file(digest)) if digest }

  class << self
    def folder = Attachment.folder("shots")
    def file(digest) = folder.join("#{digest}.webp")
  end

  def content = (self.class.file(digest).binread if digest && self.class.file(digest).file?)

  # Only the smaller copy is kept.
  def take(content)
    return if digest

    format = Attachment::PHOTOS[Marcel::MimeType.for(StringIO.new(content))] or raise Attachment::Refused, "invalid"
    # The content of a key never changes, so neither does this name.
    name = Digest::SHA256.hexdigest("shot #{key}").first(32)
    Image.convert("#{format}:-[0]", to: self.class.file(name), content:) or raise Attachment::Refused, "invalid"
    transaction do
      # If it was deleted meanwhile, the daily cleaning takes the file.
      lock!.update!(digest: name)
      Change.record(helper.job)
    end
  end
end
