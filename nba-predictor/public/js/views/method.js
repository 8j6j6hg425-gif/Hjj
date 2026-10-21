const P = (state, k, d) => (state?.params?.[k] ?? d);

export default function method(state) {
  const sd = Number(P(state, 'marginSd', 12.5)).toFixed(1);
  return `<div class="prose"><h2>Methodology</h2>
  <section class="card">
    <h3>The short version</h3>
    <p>Every morning at 6:00 AM Arizona time (MST) the Game Theory Bot pulls the schedule, scores, box scores, injuries, odds and broadcast listings. It rates all 30 teams two different ways, adjusts for the situation, plays each game 10,000 times in simulation and publishes the share of simulations each team wins. That share is the confidence score. The pick is locked at publish and graded against the final.</p>
    <p><b>No model picks NBA winners at 90%.</b> Even Vegas closing lines pick the straight-up winner only about 70–75% of the time over a season. Typical favourites here land between 55% and 80%. A genuine 85%+ game is rare and is flagged when it happens.</p>
  </section>

  <section class="card">
    <h3>1 · Elo ratings</h3>
    <p>Each team has an Elo rating (average ≈ 1500), updated after every final. Beating a stronger team or winning by more moves you further, with a dampener so blowouts by heavy favourites don't over-count.</p>
    <div class="formula">P(home) = 1 / (1 + 10^(−(R_home + ${P(state, 'eloHca', 70)} − R_away) / 400))
R' = R + ${P(state, 'eloK', 20)} · (MOV + 3)^0.8 / (7.5 + 0.006·Δwinner) · (result − P)
New season: R = 0.75·R + 0.25·1505
Elo points → scoring margin: Δ / 28</div>
    <p>The replay starts two seasons back so ratings are settled by opening night.</p>
  </section>

  <section class="card">
    <h3>2 · Efficiency model</h3>
    <p>From every box score: possessions, offensive rating (points scored per 100 possessions), defensive rating (allowed per 100), pace, and the Four Factors (shooting eFG%, turnover rate, offensive rebounding, free-throw rate). Ratings are opponent-adjusted, then blended with a prior: last season's rating, regressed one third toward league average, worth 10 games. Early in the season the prior carries most of the weight. By midseason it barely matters.</p>
    <div class="formula">possessions ≈ FGA − ORB + TOV + 0.44·FTA   (averaged over both teams)
rating = (n·this_season + 10·prior) / (n + 10)
pace   = pace_home · pace_away / league_pace
points = pace/100 · (Off_team + Def_opponent − league_avg) ± home/2</div>
  </section>

  <section class="card">
    <h3>3 · Adjustments</h3>
    <p>These are stated priors, not measurements of tonight's game:</p>
    <ul>
      <li><b>Home court:</b> +${P(state, 'hcaPts', 2.3)} points (none at neutral sites).</li>
      <li><b>Rest:</b> second night of a back-to-back −1.5; 2 days' rest +0.3; 3+ days +0.5.</li>
      <li><b>Travel:</b> −0.25 points per 1,000 miles since the last game (max −0.75), and −0.2 per time zone crossed eastbound on short rest. Distances use arena city coordinates.</li>
      <li><b>Injuries (Bayesian downgrade):</b> each player's impact is a Game Score per 36 minutes above replacement level, scaled by minutes. It is shrunk toward zero by a prior worth 5 games, so a hot two-game sample can't masquerade as a star. Last season counts at half weight. Downgrade = P(absent) × impact × share of the team's recent games he played, so absences the ratings already reflect aren't double-counted. P(absent): Out 100%, Doubtful 75%, Questionable 50%, Day-to-day 35%, Probable 15%. The cap is 10 points per team.</li>
    </ul>
  </section>

  <section class="card">
    <h3>4 · Monte Carlo simulation</h3>
    <p>Base spread = 50% Elo + 50% efficiency, then the adjustments. The simulator plays ${Number(P(state, 'mcRuns', 10000)).toLocaleString('en-US')} games with the margin drawn from a normal distribution (σ = ${sd} points) and the total from another (σ = 17). Ties go to overtime. The outputs are the win probability, the most likely score range, and the full spread and total distributions, including the chance of covering the market spread or going over the market total.</p>
    <p><b>Calibration:</b> σ is not hand-tuned. It is the root-mean-square error of the projected margin, pooled from last season's walk-forward backtest and this season's graded games, and shrunk toward 12.5. Early in the season extra uncertainty is added in proportion to how much of each team's rating still comes from the prior. A larger σ pulls every probability toward 50%. This is what keeps the confidence score honest.</p>
  </section>

  <section class="card">
    <h3>5 · Market comparison</h3>
    <div class="formula">implied(−150) = 150/250 = 60.0%    implied(+130) = 100/230 = 43.5%
no-vig(home) = implied_home / (implied_home + implied_away)</div>
    <p>The market number is the median no-vig probability across every book in the feed, labelled with the books and the snapshot time. The <b>gap</b> is the model's probability minus the market's. Gaps of 3+ points are flagged. A gap is a disagreement, not a guarantee of value. Over a season, the market is the hardest benchmark there is.</p>
  </section>

  <section class="card">
    <h3>6 · Consensus</h3>
    <p>Summarises the picks we can source: this model, the ESPN Matchup Predictor, the betting market, and, when the AI research step is configured, published picks from public models and sites found by web search. Each of these is shown with a link to its source, and anything without a source is dropped.</p>
  </section>

  <section class="card">
    <h3>Late injury news</h3>
    <p>When the AI research step is configured, it also searches the last 24 hours of reporting (beat writers, official injury reports, league news) for players the official feed doesn't list yet. Each one must come with a source link. These players enter the same Bayesian injury downgrade and are marked "from news" with that link. When the feed and the news disagree, the feed wins.</p>
  </section>

  <section class="card">
    <h3>Live win probability (Game Mode)</h3>
    <div class="formula">P(home) = Φ((lead + spread·f) / (σ·√f)),   f = minutes left / 48</div>
    <p>At tip-off this equals the pregame model; as time runs out the current lead dominates. σ is the same calibrated value the simulation uses. ESPN's own live number is shown next to it when the feed has one.</p>
  </section>

  <section class="card">
    <h3>7 · Social pulse</h3>
    <p>A short summary of current chatter (X, Reddit, news) with links. It is labelled as sentiment and is <b>never</b> an input to the math. Without the AI research step configured, it shows the latest team headlines instead.</p>
  </section>

  <section class="card">
    <h3>Rules this app keeps</h3>
    <ul>
      <li>The confidence score is the simulated win probability. Nothing is rounded up or decorated.</li>
      <li>Predictions lock at the morning publish and are graded against finals. Anything computed after tip-off is labelled and never counted.</li>
      <li>No invented data. If a stat, line, time or broadcast can't be verified at refresh, it says "not available".</li>
      <li>The season record and calibration table appear as soon as results exist. The backtest is shown separately and labelled as a backtest.</li>
      <li>Predictions are analysis, not guarantees. Nothing in this app places a bet.</li>
    </ul>
    ${state ? `<p class="small muted">Data: ${state.source}. Insights engine: ${state.params?.insightsEngine || 'none'}${state.params?.insightsModel ? ` (${state.params.insightsModel})` : ''}.</p>` : ''}
  </section></div>`;
}
