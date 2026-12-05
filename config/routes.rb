Rails.application.routes.draw do
  # Define your application routes per the DSL in https://guides.rubyonrails.org/routing.html

  # Reveal health status on /up that returns 200 if the app boots with no exceptions, otherwise 500.
  # Can be used by load balancers and uptime monitors to verify that the app is live.
  get "up" => "rails/health#show", as: :rails_health_check

  root "pages#home"
  get "/experience" => "pages#experience", as: :experience
  get "/garden"     => "pages#garden",     as: :garden
  # A single photo, opened in the viewer: /garden/20260810-172900
  resources :garden_photos, path: "garden", only: :show
  get "/contact"    => "pages#contact",    as: :contact
  post "/contact"   => "contact_forms#create"

  resources :invitations, path: "/wedding/:token", only: %i[index update] do
    get :calendar, on: :collection
  end
end
