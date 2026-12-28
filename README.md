![Break My App](logo.png)

# Break My App

**It works on your machine. Then people show up.**

Chaotic fake users hammer your local web app: rapid clicks, junk input, Back and reload at bad moments. You get a report and a video of each user.

## Try it

    npm install
    npx playwright install chromium
    npm run demo                      # terminal 1: a deliberately buggy shop
    node bin/break-my-app.js http://localhost:3000   # terminal 2

### Windows (PowerShell)

    npm.cmd install
    npx.cmd playwright install chromium
    npm.cmd run demo                  # terminal 1
    node bin/break-my-app.js http://localhost:3000   # terminal 2
    start report\index.html

Then open `report/index.html`.

Options: `--users 3 --actions 40 --seed 1 --out report --headed`

## What it catches
- JavaScript crashes
- Server errors (HTTP 500 and above)
- The same POST sent twice within a second (double charges, duplicate orders)

## Be careful
- It really clicks buttons, including Delete. Use test data and test payment keys, never a live database.
- It only accepts localhost URLs, but your local server can still call real services.
- The same seed repeats the same choices, though timing can change the outcome.
- A clean run does not prove your app has no bugs.
