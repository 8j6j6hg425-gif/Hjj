// Consensus (published picks from public models/sites) and Social Pulse (online chatter).
// With ANTHROPIC_API_KEY set, one Claude call with web search gathers both for the
// whole slate and must cite a URL for every item; anything without a source is dropped.
// Without a key, the pulse falls back to ESPN team headlines and says so.
// Pulse is sentiment — the UI never feeds it into the math.
import { teamNews } from '../sources/espn.js';
import { pool } from '../sources/http.js';

export const INSIGHTS_MODEL = process.env.NBA_INSIGHTS_MODEL || 'claude-opus-5-5';

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['games'],
  properties: {
    games: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['gameId', 'consensus', 'injuryNews', 'pulse'],
        properties: {
          gameId: { type: 'string' },
          consensus: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['source', 'pick', 'url'],
              properties: {
                source: { type: 'string' },
                pick: { type: 'string', description: 'Team abbreviation the source picks to win' },
                winProbability: { type: ['number', 'null'], description: '0-1 if the source publishes one, else null' },
                url: { type: 'string' },
              },
            },
          },
          injuryNews: {
            type: 'array',
            description: 'Players reported out or limited for this game in news published in the last 24 hours',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['team', 'player', 'status', 'url'],
              properties: {
                team: { type: 'string', description: 'Team abbreviation' },
                player: { type: 'string' },
                status: { type: 'string', enum: ['Out', 'Doubtful', 'Questionable', 'Probable'] },
                url: { type: 'string' },
              },
            },
          },
          pulse: {
            type: 'object',
            additionalProperties: false,
            required: ['summary', 'tone', 'sources'],
            properties: {
              summary: { type: 'string' },
              tone: { type: 'string', enum: ['leans home', 'leans away', 'split', 'quiet'] },
              sources: {
                type: 'array',
                items: { type: 'object', additionalProperties: false, required: ['title', 'url'], properties: { title: { type: 'string' }, url: { type: 'string' } } },
              },
            },
          },
        },
      },
    },
  },
};

const isUrl = (u) => /^https?:\/\/[^\s]+$/i.test(String(u || ''));

export function sanitize(raw, games) {
  const byId = Object.fromEntries(games.map((g) => [g.id, g]));
  const out = {};
  for (const item of raw?.games || []) {
    const g = byId[item.gameId];
    if (!g) continue;
    const teams = [g.home.abbr, g.away.abbr];
    const consensus = (item.consensus || [])
      .filter((c) => isUrl(c.url) && teams.includes(String(c.pick).toUpperCase()))
      .map((c) => ({
        source: String(c.source).slice(0, 80),
        pick: String(c.pick).toUpperCase(),
        winProbability: typeof c.winProbability === 'number' && c.winProbability > 0 && c.winProbability < 1 ? c.winProbability : null,
        url: c.url,
      }));
    const sources = (item.pulse?.sources || []).filter((s) => isUrl(s.url)).slice(0, 4);
    const pulse = sources.length && item.pulse?.summary
      ? { kind: 'sentiment', summary: String(item.pulse.summary).slice(0, 400), tone: item.pulse.tone, sources }
      : null;
    const injuryNews = (item.injuryNews || [])
      .filter((n) => isUrl(n.url) && teams.includes(String(n.team).toUpperCase()) && ['Out', 'Doubtful', 'Questionable', 'Probable'].includes(n.status) && n.player)
      .map((n) => ({ team: String(n.team).toUpperCase(), playerId: null, player: String(n.player).slice(0, 60), status: n.status, detail: 'reported in news', source: n.url, fromNews: true }));
    out[g.id] = { consensus, injuryNews, pulse };
  }
  return out;
}

async function viaClaude(games, day) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic();
  const slate = games.map((g) => `${g.id}: ${g.away.name} (${g.away.abbr}) at ${g.home.name} (${g.home.abbr})`).join('\n');
  const prompt = `NBA slate for ${day} (US Eastern date):\n${slate}\n\n` +
    'For each game, search the web and report:\n' +
    '1. consensus: picks published for this specific game by public prediction models or sites (for example ESPN BPI, Basketball-Reference, Dimers, The Athletic, Action Network, Covers, Oddshark). Include a source only if you found its pick for this game on a page you can cite, with its published win probability when it gives one. Do not include sportsbook odds; those are collected separately.\n' +
    '2. injuryNews: players reported out, doubtful, questionable or probable for this game in reporting from the last 24 hours (team beat writers, official injury reports, league news). One entry per player with the page you read it on.\n' +
    '3. pulse: a one- or two-sentence neutral summary of current online chatter about the game (X, Reddit, news): storylines, injury buzz, which side fans and writers lean toward. Cite up to 4 pages. If you find nothing current, say so in the summary, set tone to "quiet", and leave sources empty.\n' +
    'Never estimate or invent a pick, probability, quote or URL. Return every game id listed above.';
  const messages = [{ role: 'user', content: prompt }];
  let msg;
  for (let i = 0; i < 4; i++) {
    msg = await client.beta.messages.stream({
      model: INSIGHTS_MODEL,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: Math.min(30, games.length * 3) }],
      messages,
    }).finalMessage();
    if (msg.stop_reason !== 'pause_turn') break;
    const prior = messages[1]?.content || [];
    messages.splice(1, 1, { role: 'assistant', content: [...prior, ...msg.content] });
  }
  if (msg.stop_reason === 'refusal') throw new Error('insights request declined');
  const text = [...(messages[1]?.content || []), ...msg.content].filter((b) => b.type === 'text').map((b) => b.text).join('');
  return sanitize(JSON.parse(text), games);
}

async function viaHeadlines(games) {
  const teams = [...new Set(games.flatMap((g) => [g.home.abbr, g.away.abbr]))];
  const news = {};
  await pool(teams, 4, async (t) => { news[t] = await teamNews(t); });
  const out = {};
  for (const g of games) {
    const items = [...(news[g.home.abbr] || []).slice(0, 2), ...(news[g.away.abbr] || []).slice(0, 2)].filter((a) => a && !a.error);
    out[g.id] = { consensus: [], injuryNews: [], pulse: items.length ? { kind: 'headlines', summary: null, tone: null, sources: items.map((a) => ({ title: a.title, url: a.url })) } : null };
  }
  return out;
}

export async function gatherInsights(games, day, log = console) {
  if (!games.length) return { engine: 'none', byGame: {} };
  if (process.env.ANTHROPIC_API_KEY && process.env.NBA_DISABLE_INSIGHTS !== '1') {
    try {
      return { engine: 'claude-web-search', byGame: await viaClaude(games, day) };
    } catch (e) {
      log.warn?.(`[insights] Claude web search failed: ${e.message}`);
    }
  }
  try {
    return { engine: 'espn-headlines', byGame: await viaHeadlines(games) };
  } catch (e) {
    log.warn?.(`[insights] headlines failed: ${e.message}`);
    return { engine: 'none', byGame: {} };
  }
}
