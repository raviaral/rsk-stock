/**
 * NSE Watchlist Backend — fetches Yahoo Finance quotes server-side.
 *
 * Why this exists: Yahoo Finance (and NSE's own site) don't allow direct
 * browser JS calls due to CORS. A server has no such restriction — it can
 * call Yahoo directly, then hand the result to your dashboard with CORS
 * headers that DO allow browser access. This removes the need for flaky
 * public relay proxies entirely.
 *
 * DEPLOY (free, ~5 minutes):
 *   1. Create a new GitHub repo, add this file as server.js, plus the
 *      package.json below (or run `npm init -y && npm install express node-fetch cors`).
 *   2. Go to https://render.com → New → Web Service → connect the repo.
 *   3. Build command:  npm install
 *      Start command:  node server.js
 *      Instance type:  Free
 *   4. Once deployed, Render gives you a URL like:
 *        https://nse-watchlist-backend.onrender.com
 *   5. Paste that URL into BACKEND_URL at the top of nse-dashboard.html.
 *
 * Note: Render's free tier sleeps after 15 min of inactivity and takes
 * ~30-50s to wake on the next request. That's still far more reliable
 * than public CORS relays, and fine for a daily-use dashboard — the
 * dashboard's own proxy chain + manual entry cover you while it wakes.
 */

const express = require("express");
const cors = require("cors");

const app = express();
app.use(cors()); // allow any origin — this is a public read-only quote endpoint

const TICKERS = [
  "TRITURBINE.NS",
  "EPL.NS",
  "ITDC.NS",
  "WELCORP.NS",
  "PIDILITIND.NS",
];

async function fetchYahooQuote(ticker) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?interval=1d&range=1mo`;
  const res = await fetch(url, {
    headers: {
      // A browser-like User-Agent reduces the chance of Yahoo rate-limiting the request.
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      Accept: "application/json",
    },
  });

  if (!res.ok) throw new Error(`Yahoo returned HTTP ${res.status}`);
  const data = await res.json();
  const result = data?.chart?.result?.[0];
  if (!result) {
    const msg = data?.chart?.error?.description || "No result payload from Yahoo";
    throw new Error(msg);
  }

  const meta = result.meta;
  const price = meta.regularMarketPrice;
  const prevClose = meta.chartPreviousClose ?? meta.previousClose;
  const change = price - prevClose;
  const pct = (change / prevClose) * 100;

  return {
    ticker,
    price,
    change,
    pct,
    dayHigh: meta.regularMarketDayHigh,
    dayLow: meta.regularMarketDayLow,
    yearHigh: meta.fiftyTwoWeekHigh,
    yearLow: meta.fiftyTwoWeekLow,
    volume: meta.regularMarketVolume,
    currency: meta.currency || "INR",
    fetchedAt: new Date().toISOString(),
  };
}

// GET /api/quote/:ticker  e.g. /api/quote/TRITURBINE.NS
app.get("/api/quote/:ticker", async (req, res) => {
  try {
    const quote = await fetchYahooQuote(req.params.ticker);
    res.json({ ok: true, quote });
  } catch (e) {
    res.status(502).json({ ok: false, error: e.message });
  }
});

// GET /api/quotes  — all 5 tracked stocks in one call
app.get("/api/quotes", async (req, res) => {
  const results = await Promise.allSettled(TICKERS.map(fetchYahooQuote));
  const quotes = {};
  results.forEach((r, i) => {
    quotes[TICKERS[i]] =
      r.status === "fulfilled" ? { ok: true, quote: r.value } : { ok: false, error: r.reason.message };
  });
  res.json({ ok: true, quotes });
});

app.get("/", (req, res) => {
  res.json({ status: "NSE watchlist backend is running", endpoints: ["/api/quotes", "/api/quote/:ticker"] });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`NSE backend listening on port ${PORT}`));
