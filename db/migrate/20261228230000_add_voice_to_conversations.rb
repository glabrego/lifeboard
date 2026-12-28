class AddVoiceToConversations < ActiveRecord::Migration[8.1]
  def change
    # Only of what was recorded or spoken. An empty transcript is one that nobody understood.
    add_column :attachments, :seconds, :integer
    add_column :attachments, :transcript, :text
    # Where the spoken version of an answer is, until it arrives.
    add_column :messages, :speech, :string
  end
end
