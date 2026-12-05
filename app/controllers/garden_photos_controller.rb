# /garden/:id — the garden page with one photo already open in the viewer, so a
# frame can be linked to directly. The id is the photo's slug (GardenImages).
class GardenPhotosController < ApplicationController
  def show
    @photo = GardenImages.find(params[:id]) or raise ActionController::RoutingError, "Not Found"

    render "pages/garden"
  end
end
