class AddSuggestionsToQuestions < ActiveRecord::Migration[8.1]
  def change
    remove_index :questions, :message_id, unique: true
    add_index :questions, :message_id

    # The default is for the questions from before, which were alone in their message.
    add_column :questions, :position, :integer, null: false, default: 1
    # Only suggestions have a text of their own, and something that comes of them.
    add_column :questions, :text, :text
    add_column :questions, :outcome, :string
    add_column :questions, :result, :text
    add_index :questions, %i[ message_id position ], unique: true

    # Back to one question for each message, without the text of its own, a button
    # wouldn't say what it does.
    reversible do |direction|
      direction.down do
        execute "DELETE FROM question_options WHERE question_id IN (SELECT id FROM questions WHERE text IS NOT NULL)"
        execute "DELETE FROM questions WHERE text IS NOT NULL"
      end
    end
  end
end
