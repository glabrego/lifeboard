class OfflineCopiesController < ApplicationController
  def show
    render json: OfflineCopy.new
  end
end
