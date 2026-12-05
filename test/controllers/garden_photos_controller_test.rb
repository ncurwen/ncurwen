require "test_helper"

class GardenPhotosControllerTest < ActionDispatch::IntegrationTest
  test "GET /garden/:id renders the gallery with that photo open and a link preview" do
    photo = GardenImages.call.last

    get garden_photo_path(photo[:slug])

    assert_response :success
    open_index = GardenImages.call.index(photo)
    assert_select "section[data-photo-gallery-lightbox-component-open-value='#{open_index}']"
    assert_select "meta[property='og:image'][content^='http']"
    assert_select "meta[property='og:url'][content$=?]", "/garden/#{photo[:slug]}"
  end

  test "GET /garden/:id is a 404 for a photo that doesn't exist" do
    get garden_photo_path("not-a-photo")

    assert_response :not_found
  end

  test "GET /garden opens nothing and has no photo preview" do
    get garden_path

    assert_select "section[data-photo-gallery-lightbox-component-open-value]", count: 0
    assert_select "meta[property='og:image']", count: 0
  end
end
