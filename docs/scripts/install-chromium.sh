#!/usr/bin/env bash
# Installs Playwright's Chromium on a CI runner and checks that it starts. GitHub's runners have Chrome, and with
# it every system library Chromium needs, so the packages of `--with-deps` (mostly fonts) are fetched only when
# the browser does not start: a slow Ubuntu mirror once made them take a quarter of an hour.
set -u

starts() {
  node -e "require('playwright').chromium.launch().then((b) => b.close()).catch((e) => { console.error(e.message); process.exit(1); })"
}

for try in 1 2 3; do
  timeout --kill-after=10 90 npx playwright install chromium && break
  echo "::warning::Downloading Chromium failed or took longer than 90 s (try $try of 3)"
  [ "$try" = 3 ] && exit 1
  sleep 5
done
if ! starts; then
  echo "::warning::Chromium does not start on this runner: installing its system libraries"
  npx playwright install-deps chromium && starts
fi
