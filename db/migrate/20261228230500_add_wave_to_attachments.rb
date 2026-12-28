class AddWaveToAttachments < ActiveRecord::Migration[8.1]
  def change
    # How loud a voice is from its beginning to its end, one hexadecimal digit for each part.
    add_column :attachments, :wave, :string
  end
end
