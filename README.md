# Comet Helper

An Alexa skill that reads out live open-spot counts for UT Dallas parking garages (PS1, PS3, PS4) by level and permit color. This is a rebuild of my HackUTD Spring 2019 project, which placed 4th overall.

**Data source:** `https://services.utdallas.edu/transit/garages/_code.php`, the server-rendered tables behind UTD's [Available Spaces](https://services.utdallas.edu/transit/garages/) page. Each garage has a table with columns Level / Option / Available Spaces and a "Last Checked" time.

## What you can say

| Say | Alexa answers |
|---|---|
| "Alexa, open comet helper" | Welcome + examples |
| "...how many spots are open" | Total open spots in each garage |
| "...how many spots are in parking structure three" | Total plus a level-by-level, permit-by-permit breakdown |
| "...how many spots are on level two of PS one" | That one level |
| "...where can I park with an orange permit" | Total for that permit, the best garage/level, and the runner-up |
| "...I have no permit" / "...where are the most metered spots" | Same, for Pay-By-Space |

## Project layout

```
comet-helper/
├── lambda/
│   ├── index.js          # Alexa request handlers
│   ├── scraper.js        # fetch + parse _code.php, 60s cache
│   ├── package.json
│   └── test/
│       ├── fixture.html  # mock page built from real numbers
│       └── local-test.js # offline parser + handler tests
└── skill-package/
    ├── skill.json                          # manifest (for ASK CLI)
    └── interactionModels/custom/en-US.json # intents, slots, sample utterances
```

## 1. Check that the scraper matches the live page (do this first)

```bash
cd lambda
npm install
npm run scrape   # prints the parsed JSON from the live UTD page
npm test         # offline: parser assertions + sample Alexa responses
```

`npm run scrape` should print something like:

```json
{ "PS3": { "lastChecked": "11:08:59 a.m.", "levels": { "5": { "gold": 168 }, "2": { "orange": 40, "purple": 25 } } } }
```

If it prints `No garage tables found` or the levels look wrong, the real markup differs from the fixture. Save the page source over `test/fixture.html` and adjust `parse()` in `scraper.js`. The parser already handles rowspan level cells, blank level cells, and garage names given as an anchor, a caption, or a preceding heading.

## 2. Deploy: Alexa-hosted (easiest, free, no AWS account)

1. Go to [developer.amazon.com/alexa/console/ask](https://developer.amazon.com/alexa/console/ask) → **Create Skill**.
2. Name it "Comet Helper", choose locale English (US), type **Other → Custom**, hosting **Alexa-hosted (Node.js)**, template **Start from scratch**.
3. **Build** tab → **Interaction Model → JSON Editor**. Paste `skill-package/interactionModels/custom/en-US.json` → **Save** → **Build skill**.
4. **Code** tab. Replace `index.js` and `package.json` with the ones in `lambda/`, add a new file `scraper.js` → **Deploy**.
5. **Test** tab. Set testing to **Development**, then type or say "open comet helper".

The skill also works on any Echo signed in to the same Amazon account. Nothing has to be published.

## 2b. Deploy: your own AWS Lambda (alternative)

1. `cd lambda && npm install --omit=dev && zip -r ../comet-helper.zip .`
2. Create a Lambda function (Node.js 20+, **128 MB, 8 s timeout**) and upload the zip. Handler: `index.handler`.
3. Add trigger **Alexa Skills Kit** and paste your skill ID.
4. In the developer console, go to **Endpoint** → AWS Lambda ARN and paste the function ARN.

(Or use the ASK CLI: put your ARN in `skill-package/skill.json`, then `ask deploy`.)

## Design notes

- **Caching:** results are kept in memory for 60 s, and the cache persists across warm Lambda invocations, so a burst of requests hits UTD's server only once.
- **Timeouts:** the fetch aborts after 4 s, so Alexa gets a friendly error instead of hitting its ~8 s limit.
- **Entity resolution:** "garage three", "p s three" and "parking structure 3" all resolve to slot ID `PS3`. Likewise "metered", "visitor" and "no permit" all resolve to `paybyspace`.
- **Be polite to the source:** the requests send an identifying User-Agent, and the cache keeps traffic to roughly one request per minute at most.

## Ideas to extend

- APL visual card for Echo Show (a per-level bar chart)
- "Remember my permit" with persistent attributes (DynamoDB), so "Alexa, where should I park?" works without naming a color
- A second data source, e.g. UT Austin's garage availability, behind the same interface
