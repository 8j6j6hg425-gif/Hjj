// Market comparison: American moneylines → implied probability → no-vig probability.
//   implied(−150) = 150 / 250 = 0.600     implied(+130) = 100 / 230 = 0.435
//   vig = implied_home + implied_away − 1;  no-vig_home = implied_home / (implied_home + implied_away)
export function implied(ml) {
  if (ml === null || ml === undefined) return null;
  return ml < 0 ? -ml / (-ml + 100) : 100 / (ml + 100);
}

export function decimalOdds(ml) {
  return ml < 0 ? 1 + 100 / -ml : 1 + ml / 100;
}

// Expected profit on a $100 stake at a given price if the true win probability is p.
export function evPer100(p, ml) {
  return p * (decimalOdds(ml) - 1) * 100 - (1 - p) * 100;
}

export function bookLine(b) {
  const ih = implied(b.homeML);
  const ia = implied(b.awayML);
  if (ih === null || ia === null) return { ...b, impliedHome: ih, impliedAway: ia, noVigHome: null, vig: null };
  return { ...b, impliedHome: ih, impliedAway: ia, noVigHome: ih / (ih + ia), vig: ih + ia - 1 };
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Market consensus across books (median of no-vig probabilities, spreads and totals). */
export function consensus(books) {
  const lines = books.map(bookLine);
  const withML = lines.filter((l) => l.noVigHome !== null);
  const best = (side) => {
    const key = side === 'home' ? 'homeML' : 'awayML';
    let top = null;
    for (const l of lines) if (l[key] !== null && (!top || decimalOdds(l[key]) > decimalOdds(top.ml))) top = { ml: l[key], book: l.book };
    return top;
  };
  return {
    books: lines,
    noVigHome: withML.length ? median(withML.map((l) => l.noVigHome)) : null,
    spread: median(lines.map((l) => l.spread).filter((x) => x !== null)),
    total: median(lines.map((l) => l.total).filter((x) => x !== null)),
    bestHome: best('home'),
    bestAway: best('away'),
    bookCount: lines.length,
  };
}

export const EDGE_FLAG = 0.03; // flag a model–market gap of 3+ percentage points
