#!/usr/bin/env bash
# Playwright's Chromium for the browser-mode tests, on GitHub's runner (CHORE-CI-17). Run by the
# action beside it, from the root of the checkout, after ./.github/actions/setup.
#
# No system packages: the runner's image has every library Chromium needs, and `--with-deps` only
# added fonts and newer versions of what is there, from a mirror that once took 17 minutes for
# 23 MB. What proves it is the start at the end: Playwright's own check of the libraries looks in a
# folder its new builds don't have, and says nothing.
#
# A try normally takes 8 s. One that is stopped can be run again: Playwright keeps the browsers it
# finished and starts the others over. Two tries and the start end within 4 minutes.
set -euo pipefail

TRY_SECONDS=${CHROMIUM_TRY_SECONDS:-90}

download() {
	timeout --kill-after=5 "$TRY_SECONDS" pnpm exec playwright install chromium
}

if ! download; then
	echo "::warning title=Chromium for the tests::cdn.playwright.dev failed, or took more than ${TRY_SECONDS} s. Trying once more."
	if ! download; then
		echo "::error title=Chromium for the tests::cdn.playwright.dev failed twice, or took more than ${TRY_SECONDS} s each time. Nothing of ours is wrong: run the job again later."
		exit 1
	fi
fi

if ! timeout --kill-after=5 30 pnpm exec node --input-type=module -e "
	import { chromium } from 'playwright';
	const browser = await chromium.launch();
	console.log('Chromium ' + browser.version() + ' starts');
	await browser.close();
"; then
	echo "::error title=Chromium for the tests::It is there but doesn't start. If the lines above name a missing library, the runner's image no longer has it: install its package here."
	exit 1
fi
