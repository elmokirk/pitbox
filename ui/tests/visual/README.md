# UI checks and screenshots

Install the UI dependencies and Playwright Chromium. Build the app before running the checks.

    npm ci
    npm ci --prefix ui
    npx --prefix ui playwright install chromium
    npm run build --prefix ui
    npm run test:ux --prefix ui

Pass an external evidence directory and one or more local routes to capture PNGs at 1280×800 and 1440×900.

    node ui/tests/visual/capture.mjs --out ../private-evidence/ / /audit /ingest /skills/fixture-active

Use the optional --fixture large argument for 500 Skills. The default contains five libraries of 20 Inbox Skills, four active records including two Off units, and synthetic sources for import and adoption. The harness uses the checkout's lifecycle spelling so it runs before and after the Inbox rename.

Register dialogs in ui/tests/ux/modals/<ticket>.json. Use the browser runner fixture and shared click counter for journey specs. Keep state specs in ui/tests/ux/states/<ticket>.spec.mjs. A todo(<ticket>) expected failure stays linked to its owner until the owner makes the assertion pass and removes the marker.
