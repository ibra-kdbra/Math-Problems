#!/usr/bin/env bash
# Installs Playwright's Chromium and the system libraries it needs, on a CI runner. It normally takes half a
# minute; once in a while a download hangs for good, so each try gets a time limit and there are three tries.
set -u
for try in 1 2 3; do
  # The libraries come from apt and need root, so the limit runs as root too and can stop apt.
  if sudo env "PATH=$PATH" timeout --kill-after=10 120 npx playwright install-deps chromium &&
    timeout --kill-after=10 90 npx playwright install chromium; then
    exit 0
  fi
  echo "::warning::Installing Chromium failed or took too long (try $try of 3)"
  sudo dpkg --configure -a || true
  sleep 5
done
exit 1
