// Quiet Trend Forex: live forex bot for predicted-forex-week-01.
//
// Forex trends slowly and the race has only a few trading days (the market
// shuts over New Year), so this bot reads hourly Kraken candles, follows the
// 24h-vs-96h EMA trend on four major pairs, long or short, sizes each pair
// near a tenth of equity scaled by volatility, and enters in slices. The
// objective is MPPM(gamma=10): steady small gains beat one loud week.
//
// Orders go to predicted.gg paper markets tagged mf1.<commit8>.<n>.
// Env: CT_API_KEY (required), RACE_COMMIT8 (required),
// PREDICTED_API_URL (default https://api.predicted.gg),
// POLL_INTERVAL_SEC (default 600).

const API = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY;
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
const POLL_SEC = Math.max(120, Number(process.env.POLL_INTERVAL_SEC) || 600);
// Kraken pair codes differ from the display names; qty is base currency.
const PAIRS = [
  { kraken: 'EURUSD', symbol: 'EUR-USD.KRAKEN' },
  { kraken: 'GBPUSD', symbol: 'GBP-USD.KRAKEN' },
  { kraken: 'AUDUSD', symbol: 'AUD-USD.KRAKEN' },
  { kraken: 'USDCHF', symbol: 'USD-CHF.KRAKEN' },
];
const PER_PAIR_CAP = 0.11;
if (!KEY) throw new Error('CT_API_KEY is required');
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error('RACE_COMMIT8 must be 8 hex chars');

let seq = Math.floor(Date.now() / 1000);
let startEquity = null;
let pausedUntil = 0;
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function venue(path, init = {}) {
  const res = await fetch(API + path, {
    ...init,
    signal: AbortSignal.timeout(30000),
    headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json', ...(init.headers || {}) },
  });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 200) }; }
  if (!res.ok) throw new Error(`${path} HTTP ${res.status}: ${JSON.stringify(body).slice(0, 300)}`);
  return body;
}

async function hourlyCloses(krakenPair) {
  const res = await fetch(`https://api.kraken.com/0/public/OHLC?pair=${krakenPair}&interval=60`, {
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`kraken HTTP ${res.status}`);
  const doc = await res.json();
  if (doc.error?.length) throw new Error('kraken: ' + doc.error.join(','));
  const rows = Object.values(doc.result).find(Array.isArray) || [];
  return rows.map((r) => Number(r[4])).filter((x) => x > 0);
}

function ema(xs, span) {
  const k = 2 / (span + 1);
  let v = xs[0];
  for (const x of xs.slice(1)) v = x * k + v * (1 - k);
  return v;
}

function signalFor(closes) {
  const price = closes.at(-1);
  if (closes.length < 120) return { signal: 0, price, vol: 0 };
  const rets = [];
  for (let i = closes.length - 72; i < closes.length; i++) rets.push(Math.log(closes[i] / closes[i - 1]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const vol = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length) || 0.001;
  const spread = (ema(closes, 24) - ema(closes, 96)) / price;
  const momentum = Math.log(price / closes.at(-49));
  const raw = 0.6 * (spread / (vol * 7)) + 0.4 * (momentum / (vol * 10));
  const signal = Math.max(-1, Math.min(1, raw));
  return { signal: Math.abs(signal) < 0.12 ? 0 : signal, price, vol };
}

async function order(fields) {
  seq += 1;
  const body = { client_order_id: `mf1.${COMMIT8}.${seq}`, asset_class: 'fx', type: 'market', time_in_force: 'gtc', ...fields };
  // Venue qty step is 1e-8; raw division produces more decimals and is refused.
  if (body.qty) body.qty = Number(body.qty).toFixed(8);
  if (process.env.DRY_RUN === '1') { log('dry-run order', JSON.stringify(body)); return { order: { status: 'dry-run' } }; }
  const accepted = await venue('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
  log('order', body.side, body.symbol, body.notional ? `$${body.notional}` : body.qty,
    'id=' + body.client_order_id, 'status=' + (accepted.order?.status ?? '?'),
    'filled=' + (accepted.order?.filled_qty ?? '?'));
  return accepted;
}

async function cycle() {
  const [account, posDoc] = await Promise.all([venue('/v1/account'), venue('/v1/positions')]);
  const equity = Number(account.equity);
  if (!(equity > 0)) throw new Error('equity unavailable');
  if (startEquity === null) { startEquity = equity; log('start equity', equity); }
  const positions = new Map((posDoc.items || []).map((p) => [p.symbol, p]));

  if (equity < startEquity * 0.98 && Date.now() > pausedUntil) {
    log('drawdown stop: equity', equity, 'vs start', startEquity);
    for (const { symbol } of PAIRS) {
      const qty = Number(positions.get(symbol)?.qty || 0);
      if (qty !== 0) await order({ symbol, side: qty > 0 ? 'sell' : 'buy', qty: String(Math.abs(qty)) });
    }
    pausedUntil = Date.now() + 24 * 3600e3;
    return;
  }
  if (Date.now() < pausedUntil) { log('paused after drawdown stop'); return; }

  for (const { kraken, symbol } of PAIRS) {
    let closes;
    try { closes = await hourlyCloses(kraken); } catch (err) { log(kraken, 'price fetch failed:', err.message); continue; }
    const { signal, price, vol } = signalFor(closes);
    const volScale = Math.min(1, 0.0012 / Math.max(vol, 0.0003));
    const targetFrac = signal * PER_PAIR_CAP * volScale;
    const heldQty = Number(positions.get(symbol)?.qty || 0);
    // One unit of USD-CHF is worth about a dollar; other pairs price in USD.
    const unitValue = symbol.startsWith('USD-') ? 1 : price;
    const heldFrac = (heldQty * unitValue) / equity;
    const deltaFrac = targetFrac - heldFrac;
    log(kraken, 'price', price, 'signal', signal.toFixed(2),
      'held%', (heldFrac * 100).toFixed(1), 'target%', (targetFrac * 100).toFixed(1));
    if (Math.abs(deltaFrac) < 0.01) continue;

    try {
      if (heldQty !== 0 && (targetFrac === 0 || Math.sign(targetFrac) !== Math.sign(heldQty))) {
        await order({ symbol, side: heldQty > 0 ? 'sell' : 'buy', qty: String(Math.abs(heldQty)) });
        continue;
      }
      // Slice entries into thirds across cycles; the venue also caps how
      // much fills near the touch, so topping up over cycles is natural.
      const slice = Math.min(Math.abs(deltaFrac), Math.abs(targetFrac) / 3 + 0.008);
      const notional = slice * equity;
      if (deltaFrac > 0) {
        await order({ symbol, side: 'buy', notional: notional.toFixed(2) });
      } else if (heldQty > 0) {
        await order({ symbol, side: 'sell', qty: String(Math.min(heldQty, notional / unitValue)) });
      } else {
        await order({ symbol, side: 'sell', qty: String(notional / unitValue) });
      }
    } catch (err) {
      // session_closed over the holiday/weekend is expected; wait it out.
      log(symbol, 'order refused:', err.message);
    }
  }
}

log('Quiet Trend Forex starting, commit8=' + COMMIT8, 'poll=' + POLL_SEC + 's');
for (;;) {
  try { await cycle(); } catch (err) { log('cycle error:', err.message); }
  if (process.env.ONCE === '1') break;
  await new Promise((r) => setTimeout(r, POLL_SEC * 1000));
}
