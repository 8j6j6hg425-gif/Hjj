# Game Theory Bot: NBA predictions

A daily NBA prediction app. Every morning at 06:00 Arizona time (MST) the Game Theory Bot analyses each game on the slate and publishes:

- the predicted winner
- the win probability
- a confidence score, which *is* that calibrated probability
- the projected score and score range
- a short mathematical analysis
- an honest comparison with Vegas

It also shows consensus picks, social chatter labelled as sentiment, and where to watch each game.

The app is mobile-first and iPhone-friendly. It ships as a PWA and wraps for the App Store with Capacitor. It has no framework and runs on Node ≥ 20.

| Today | Watch | Game Mode | Pick of the Day | Charts |
| --- | --- | --- | --- | --- |
| ![](docs/screenshots/light-today.png) | ![](docs/screenshots/light-watch.png) | ![](docs/screenshots/dark-game.png) | ![](docs/screenshots/light-pick.png) | ![](docs/screenshots/light-charts.png) |

*The screenshots use the synthetic test feed (note the "Test mode" banner). They are not real games.*

## Run it

```bash
cd nba-predictor
npm install
npm start                 # http://localhost:8788 — refreshes on start, then on schedule
npm run refresh           # one-off refresh (cron-friendly); --republish overwrites today's lock
npm test                  # unit + pipeline tests (synthetic fixture feed, no network)
npm run e2e               # iPhone-viewport screenshots + checks, light & dark
```

| Env var | Purpose |
| --- | --- |
| `PORT` | Server port (default 8788). |
| `NBA_DATA_DIR` | Where the JSON store lives (default `./data`). |
| `ANTHROPIC_API_KEY` | Turns on the AI research step: one Claude call per slate with web search gathers **published picks** (consensus) and **current chatter** (social pulse). Every item must cite a URL or it is dropped. Without a key, the pulse falls back to ESPN team headlines and says so. |
| `NBA_INSIGHTS_MODEL`, `NBA_DISABLE_INSIGHTS=1` | Override the research model (default `claude-opus-5-5`) or switch the step off. |
| `NBA_ADMIN_TOKEN` | Enables `POST /api/refresh` (Bearer token; `?republish=1` re-publishes). |
| `NBA_NO_SCHEDULER=1` | Serve only; run refreshes from cron instead. |
| `NBA_FIXTURE_DIR`, `NBA_NOW` | **Test mode only**: read feeds from fixture files and pin the clock. The UI shows a "Test mode" banner. |

## Watching games

- **Watch tab:** every game on the slate, live scores, and a button for each official place it airs. Your services come first, and free over-the-air options are always shown. Buttons open the provider's own app or site (Peacock, Prime Video, DIRECTV, the ESPN app, NBA League Pass), where you're already signed in. **The app never asks for or stores passwords.** It never embeds or re-streams video. It doesn't link to unlicensed streams.
- **Network routing:**
  - NBC → antenna (free), Peacock, DIRECTV
  - Peacock / NBCSN → Peacock
  - Prime Video → Prime
  - ABC → antenna (free), DIRECTV, the ESPN app
  - ESPN → DIRECTV, the ESPN app
  - NBA TV → DIRECTV
  - local channels → DIRECTV in-market, League Pass out-of-market

  Netflix carries no live NBA games, so it never appears as an option.
- **Over the air:** enter your local ABC/NBC/CBS/FOX channel numbers in Watch settings (look them up on the [FCC DTV Reception Maps](https://www.fcc.gov/media/engineering/dtvmaps)). With an **HDHomeRun** network tuner on your Wi-Fi, the antenna button plays the live channel in VLC (`vlc-x-callback://…/stream?url=http://<tuner>:5004/auto/v<channel>`). Settings are kept only on the device.
- **Game Mode** (`#/game/<id>`) is a dark, broadcast-style live companion, inspired by stats-overlay telecasts such as Peacock's Performance View. It shows the scorebug, live win probability with its path through the game, shooting streaks, scoring runs, leaders, a team-stat comparison, the linescore and play-by-play. It refreshes every 15 s from `GET /api/live/<id>` (ESPN game summary, cached 15 s). It sits beside the video in the provider's app and shows no video itself.

## The math stack

1. **Elo** for all 30 teams, replayed from two seasons back and updated after every final. K = 20, home +70, a margin-of-victory multiplier, and 25% regression to 1505 between seasons. 28 Elo ≈ 1 point.
2. **Efficiency model.** Possessions, offensive and defensive rating per 100, pace and the Four Factors are computed from every box score. Ratings are opponent-adjusted and Bayesian-blended with last season (regressed one third, worth 10 games). The projected score is `pace/100 · (Off + oppDef − league)` ± home court.
3. **Monte Carlo.** Each game is simulated 10,000 times, with margin ~ N(spread, σ) and total ~ N(total, 17); ties go to overtime. The RNG is seeded per game, so a published number is reproducible. The outputs are the win probability, the middle-50% score range, the spread and total distributions, and the probabilities of covering the market spread or going over the market total.
4. **Adjustments** in points:
   - home court +2.3
   - back-to-back −1.5; 2 days' rest +0.3; 3+ days +0.5
   - travel −0.25 per 1,000 mi, and −0.2 per time zone crossed eastbound
   - injuries, as a Bayesian downgrade: Game Score per 36 minutes above replacement, shrunk toward zero (prior worth 5 games) × P(absent | status) × share of recent games played, capped at 10 points
5. **Market comparison.** Moneylines become implied probabilities, then no-vig probabilities, taking the median across books. The book names and snapshot time are shown. Gaps of 3+ points are flagged.
6. **Consensus.** This model, the ESPN Matchup Predictor, the market, and cited picks from public sites (AI research step).
7. **Late injury news** (AI research step): players reported out, doubtful, questionable or probable in the last 24 hours who aren't in the feed yet. Each must have a source link. They feed the same Bayesian downgrade and are marked "from news". The feed wins on conflicts.
8. **Social pulse.** A cited summary of chatter, labelled as sentiment. It is never an input to the math.

Final spread = 0.5 × Elo + 0.5 × efficiency, plus the adjustments.

## Calibration rules (enforced in code)

- The confidence score is the simulated probability. σ is not hand-tuned: it is the RMS error of projected margins, pooled from last season's **walk-forward backtest** and this season's graded games, shrunk toward 12.5 and bounded to [10.5, 15]. Early in the season, extra uncertainty is added in proportion to how much of each rating still comes from the prior.
- 85%+ games are flagged as rare. The Methodology tab explains that no model picks NBA winners at 90%, and that Vegas closing lines hit about 70–75%.
- **Predictions lock at the first publish of the day** (`data/predictions/<day>.json`) and are graded against finals. A prediction computed after tip-off is labelled "computed after tip, not counted in record" and is never locked or graded.
- The Season tab shows the live record (Brier score, log loss, calibration buckets) as soon as results exist. The backtest is shown separately and labelled.

## Data and honesty

- **Source:** ESPN's public site API (`site.api.espn.com`) supplies the scoreboard and schedule, box scores, multi-book odds (`pickcenter`), the matchup predictor, injuries, broadcasts and news. Every parser is defensive: a field the feed doesn't carry shows "not available". Nothing is filled in by guesswork.
- **Watch box:** each listed network is marked FREE (over-the-air ABC, NBC, CBS, FOX and known local stations) or Subscription (ESPN, TNT, Peacock, Prime Video, League Pass, regional networks). Anything unrecognised shows "Check provider" rather than a guess.
- **Odds** are labelled with the book and the snapshot time. Intraday snapshots (every 2 hours) drive the line-movement chart and a "latest" note. They never change the locked pick.
- Arena coordinates in `server/teams.js` are used only for travel distance. Arena names shown in the UI come from the feed.

## Schedule (America/Phoenix, no DST)

| Time | Job |
| --- | --- |
| 06:00 | Morning publish: schedule + results → Elo → ratings → predictions + Pick of the Day (locked) → consensus/pulse |
| 08:00–16:00, every 2 h | Odds and injury snapshot |
| 16:00–01:30, every 20 min | Results → grading, Elo and ratings updates after finals |

The app's "today" flips at 06:00 MST, so last night's slate (with results) stays up until the new one is published.

## Layout

```
server/
  index.js            HTTP: static PWA, GET /api/state (gzip + ETag), /api/live/<id>, /api/health, POST /api/refresh
  live.js             Game Mode feed: score, clock, runs, streaks, leaders, live win probability
  scheduler.js        Phoenix-time cadence
  refresh.js          pipeline: seasons → box scores → backtest → slate → lock → grade → state.json
  sources/espn.js     feed client + parsers;  sources/http.js fetch w/ retries
  model/              elo · efficiency · adjust · montecarlo · market · predict · calibration
  enrich/             broadcast (FREE/subscription) · insights (consensus + pulse)
  teams.js            30 teams, aliases, travel geometry
public/               PWA: Today · Watch (+ Game Mode) · Pick · Charts · Teams · Season · Method
test/                 unit + pipeline tests, synthetic fixture generator, e2e screenshots
```

## App Store build (Capacitor, iOS)

1. Deploy the server somewhere with HTTPS and set `<meta name="api-base" content="https://your-host">` in `public/index.html`. The API sends CORS headers.
2. On a Mac with Xcode: `npx cap add ios && npx cap sync ios`, then open `ios/App/App.xcworkspace`.
3. Use `public/icons/icon-1024.png` as the App Store icon.
4. For review notes: the app provides sports analysis only. It takes no wagers, links to no sportsbook, and shows a responsible-gambling line (1-800-GAMBLER). Odds are informational.

Predictions are analysis, not guarantees. Nothing in the app places a bet.
