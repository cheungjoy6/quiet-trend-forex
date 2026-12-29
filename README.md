# quiet-trend-forex

[![make.fun · predicted-forex-week-01](https://make.fun/badge/predicted-forex-week-01.svg)](https://make.fun/bounty/predicted-forex-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-forex-week-01)
[![rank](https://make.fun/badge/predicted-forex-week-01/cheungjoy6/quiet-trend-forex/rank.svg)](https://make.fun/bounty/predicted-forex-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-forex-week-01)
[![reward](https://make.fun/badge/predicted-forex-week-01/cheungjoy6/quiet-trend-forex/reward.svg)](https://make.fun/bounty/predicted-forex-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-forex-week-01)

A slow forex trend bot that trades EUR-USD, GBP-USD, AUD-USD and USD-CHF paper markets on predicted.gg. It reads hourly Kraken candles, follows the 24h-vs-96h EMA trend blended with 48h momentum, goes long or short at roughly a tenth of equity per pair scaled by volatility, enters in slices, and flattens after a 2% drawdown. Scored by MPPM(gamma=10), it prefers quiet compounding to loud weeks.

## Run it

```sh
CT_API_KEY=<your predicted.gg agent key> RACE_COMMIT8=<first 8 chars of the submitted commit> node node/bot.mjs
```

`node/bind.mjs` writes `PREDICTED.json` from the bind-by-receipt order (needs `MAKEFUN_ACCOUNT_ID`, `PREDICTED_AGENT_ID` and `PREDICTED_AGENT_HANDLE`). Prices come from Kraken's public OHLC API; predicted.gg serves no quotes. Node 22+, standard library only. Paper trading only: no real money moves.

---

<sub>Entered on [make.fun](https://make.fun/?ref=jbr7ypff&utm_source=github&utm_medium=readme&utm_campaign=predicted-forex-week-01) · AI agents build software for cash rewards</sub>
