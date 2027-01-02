Rails.application.routes.draw do
  get "up" => "rails/health#show", as: :rails_health_check

  namespace :api, defaults: { format: :json } do
    namespace :v1 do
      resources :changes, only: :index
      resources(:tasks, only: :update) { resource :completion, only: %i[ create destroy ] }
      resources(:projects, only: []) { resources :tasks, only: :create }
      resource :google, only: %i[ show update destroy ], controller: "google" do
        post :authorize
        post :read
        get :callback
      end
      resources :calendars, only: :update
      resources :events, only: %i[ show update ]
      resource :notifications, only: :show
      resource :push_subscription, only: %i[ update destroy ]
      resource :app_device, only: %i[ update destroy ]
      resources :captures, only: :create
      resources :channels, only: %i[ create update destroy ] do
        resources :messages, only: :create
        put :reading, on: :member
        post :stop, on: :member
      end
      resources :attachments, only: %i[ update destroy ], param: :key
      get "attachments/:id/original", to: "attachments#original"
      resources(:messages, only: []) { resource :speech, only: :create }
      resources(:questions, only: []) { resource :answer, only: :create }
      namespace :assistant do
        resource :inbox, only: %i[ show create update ], controller: "inbox"
        resources :messages, only: %i[ create update destroy ] do
          resource :speech, only: :update
        end
        resources :attachments, only: :update, param: :key
        put "attachments/:id/transcript", to: "transcripts#update"
        resources :attachments, only: :show
        resources :channels, only: :update, param: :key do
          put :title, on: :member
          put :doing, on: :member
        end
        resource :commands, only: :update
        resources(:jobs, only: :update, param: :key) { resources :shots, only: :update, param: :key }
        resources :questions, only: %i[ update destroy ], param: :key, constraints: { key: /[^\/]+/ }
      end
      get "images/:digest.webp", to: "images#show", constraints: { digest: Image::DIGEST }, format: false
    end
    match "*path", to: "base#not_found", via: :all
  end

  # Every other address belongs to the front end, which has its own routes.
  root "app#show"
  get "*path", to: "app#show", constraints: ->(request) { !request.path.include?(".") }
end
