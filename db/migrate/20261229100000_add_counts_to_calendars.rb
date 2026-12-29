class AddCountsToCalendars < ActiveRecord::Migration[8.1]
  def change
    # Whether its events take his time, in the hours of each day of the calendar.
    add_column :calendars, :counts, :boolean, default: false, null: false

    # The main calendar and the one of work have the address of an account. The others
    # that exist in Google have one made by it.
    reversible do |direction|
      direction.up { execute "UPDATE calendars SET counts = TRUE WHERE external_id NOT LIKE '%calendar.google.com'" }
    end
  end
end
