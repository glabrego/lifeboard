Rails.application.routes.draw do
  root "home#show"

  resources :coffees, only: %i[ index show ], path: "cafes"
  resource :device, only: :show, path: "aparelho"
  resource :offline_copy, only: :show, path: "offline", defaults: { format: :json }

  get "manifest" => "rails/pwa#manifest", as: :pwa_manifest, defaults: { format: :json }
  get "service-worker" => "rails/pwa#service_worker", as: :pwa_service_worker, defaults: { format: :js }
  get "up" => "rails/health#show", as: :rails_health_check
end
