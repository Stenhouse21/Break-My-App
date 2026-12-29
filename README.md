![Break My App](logo.png)

# Break My App 2

**It works on your machine. Then people show up.**

Four awkward fake users hammer your web app. You get a survival score, a list of what broke with a tip for fixing it, a video of each user and a command to replay each problem.

| User | What they do |
|---|---|
| The Toddler | taps everything |
| The Impatient One | clicks six times and hits Enter |
| The Poet | types far too much |
| The Wanderer | goes back and reloads |

## Try it (needs Node.js 18.17 or newer)

    npm install
    npx playwright install chromium
    npm run demo                                     # window 1: a deliberately buggy shop
    node bin/break-my-app.js http://localhost:3000   # window 2

Then open `report/index.html`.

On Windows PowerShell, type `npm.cmd` and `npx.cmd` instead of `npm` and `npx`.

## Commands

    node bin/break-my-app.js <url>           test an app
    node bin/break-my-app.js replay 2        repeat the steps behind problem 2
    node bin/break-my-app.js login <url>     sign in once, then add --login
    node bin/break-my-app.js verify <url>    prove you own an online site

## Options

    --users toddler,poet    pick personalities
    --actions 40            moves per user
    --seed 2                try different choices
    --avoid "Buy,Send"      leave these alone too
    --also http://localhost:4000   allow your separate local API
    --phone                 phone-sized screen
    --slow                  slow network
    --open  --login  --headed  --no-video  --out folder  --allow-destructive

## Saved settings
Put a `break-my-app.json` in your folder to avoid retyping options:

    { "actions": 60, "avoid": "Buy,Send", "ignore": "analytics" }

Problems are ranked High, Medium or Low, with a screenshot each. `report/issues.md` is ready to paste into GitHub.

## Checking your fixes
Run it again after a fix: it says how many problems are new and how many were not seen this time. In automated pipelines, `--fail-on high` fails only on serious problems.

## What it catches
JavaScript crashes, console errors, server errors (500+), broken links and missing files (404), and the same POST sent twice within a second.

## Testing an online site
Only sites you own. Run `verify`, upload the code it gives you to `/break-my-app.txt`, then run as normal. It needs https and goes slowly.

## Be careful
- Use test accounts, test data and test payment keys. Use a staging copy, not your live site.
- Delete, Remove, Log out, Unsubscribe and similar are left alone, going by their English names. **A destructive button with another name, or a link that changes data, can still be clicked.**
- Page loads and data sent to other addresses are blocked. Ordinary downloads of images and scripts are not. Your own server can still call real services.
- The `.break-my-app` folder holds your saved login. Keep it private.
- The same seed makes the same choices, though timing can change the outcome.
- A clean run does not prove your app has no bugs.

## Tests

    npm test
