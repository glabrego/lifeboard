# Run using bin/ci

CI.run do
  step "Setup", "bin/setup --skip-server"

  step "Style: Ruby", "bin/rubocop"
  step "Types: Front end", "npm run check"

  step "Security: Gem audit", "bin/bundler-audit"
  step "Security: Brakeman code analysis", "bin/brakeman --quiet --no-pager --exit-on-warn --exit-on-error"

  step "Tests: API", "bin/rails test"
  step "Tests: Front end", "npm test"
  step "Build: Front end", "npm run build"
  step "Tests: Browser", "npm run test:browser"
end
