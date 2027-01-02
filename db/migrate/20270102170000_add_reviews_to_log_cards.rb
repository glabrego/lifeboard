class AddReviewsToLogCards < ActiveRecord::Migration[8.1]
  def change
    change_table :log_cards, bulk: true do |t|
      # What a review is about, as he wrote it: "Filme", "Livro".
      t.string :about
      t.string :rating
    end
  end
end
