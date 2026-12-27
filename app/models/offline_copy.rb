# What a device needs to show all of Lifeboard without the server: every page,
# with a digest that changes when its content does, and every asset.
# See docs/decisions/0010-offline-reading.md
class OfflineCopy
  include Rails.application.routes.url_helpers

  OWN_ASSETS = Rails.root.join("app/assets/").to_s

  def as_json(*)
    { build:, data_as_of: Source.vault.read_at&.iso8601, pages:, assets: }
  end

  def pages
    coffees = Coffee.includes(:note).order(:id).to_a
    everything = [ coffees.map { |coffee| version(coffee) }, Source.vault.failing? ]

    {
      root_path => digest(everything, Date.current),
      coffees_path => digest(everything),
      device_path => digest,
      **coffees.to_h { |coffee| [ coffee_path(coffee), digest(version(coffee)) ] }
    }
  end

  def assets
    own = Rails.application.assets.load_path.assets.select { |asset| asset.path.to_s.start_with?(OWN_ASSETS) }
    # The same addresses the pages use, whether or not assets are precompiled.
    own.map { |asset| Rails.application.assets.resolver.resolve(asset.logical_path.to_s) }.sort + [ "/icon.png", pwa_manifest_path ]
  end

  private
    def build = Rails.configuration.x.build
    def version(coffee) = [ coffee.id, coffee.updated_at.to_f, coffee.note.problems.size ]
    def digest(*parts) = Digest::SHA256.hexdigest([ build, *parts ].to_json).first(16)
end
