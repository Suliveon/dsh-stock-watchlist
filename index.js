/**
 * Host half of the dsh-stock-panel bundle.
 *
 * The Client half (client.js) renders the sidebar 「股票」 entry and the watchlist
 * view. This half owns the one thing the view cannot do for itself: reading a
 * snapshot of A-share quotes, which needs a server-side fetch (the browser cannot
 * reach these quote endpoints cross-origin).
 *
 * It exposes exactly one route, `/plugins/dsh-stock-panel/quotes`, which the
 * Client fetches with same-origin credentials.
 *
 * Data source: a three-tier fallback chain, tried in order per request:
 *   1. 东方财富 push2  — richest feed (price / change / open / high / low /
 *      volume / amount / turnover / PE / PB / amplitude / market cap)
 *   2. 腾讯 qt.gtimg.cn — same field coverage, GBK encoded
 *   3. 新浪 hq.sinajs.cn — last-resort feed; covers price / change / OHLC /
 *      volume / amount but has no PE, market cap or turnover
 *
 * The chain is per-symbol: a symbol the primary feed cannot serve (e.g. a
 * suspended stock, or a feed that is down) is retried on the next source, so a
 * single dead feed never blanks the whole watchlist. Every quote carries the
 * `source` that answered it, and the response reports the sources actually used.
 */

const ROUTE_PATH = "/plugins/dsh-stock-watchlist/quotes";
const REQUEST_TIMEOUT_MS = 15000;
const MAX_SYMBOLS = 50;

const EASTMONEY_QUOTE_URL =
  "https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&invt=2&secids=";
const EASTMONEY_FIELDS = "f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f12,f13,f14,f15,f16,f17,f18,f20,f21,f23";
const TENCENT_QUOTE_URL = "https://qt.gtimg.cn/q=";
const SINA_QUOTE_URL = "https://hq.sinajs.cn/list=";

const SOURCE_LABEL = {
  eastmoney: "东方财富",
  tencent: "腾讯",
  sina: "新浪",
};

/**
 * Map a bare 6-digit code or an already-prefixed symbol to Tencent's `sh`/`sz`/`bj` form.
 * Returns null when the input is not a recognised A-share symbol.
 */
function normalizeSymbol(input) {
  const raw = String(input ?? "").trim().toUpperCase();
  const match = raw.match(/^(SH|SZ|BJ)?(\d{6})$/);
  if (!match) return null;
  const [, prefix, code] = match;
  if (prefix) return `${prefix}${code}`.toLowerCase();
  // 北交所：920xxx 新号，以及 4xxxxx / 8xxxxx 老号段。
  if (code.startsWith("920") || code[0] === "4" || code[0] === "8") return "bj" + code;
  // 沪市：6xxxxx 主板、68xxxx 科创板、5xxxxx 基金、900xxx B 股。
  if (code[0] === "6" || code[0] === "5" || code[0] === "9") return "sh" + code;
  // 深市：00xxxx 主板、30xxxx 创业板、20xxxx B 股。
  return "sz" + code;
}

/** Eastmoney's `secid` form: SH is market `1`, SZ and BJ are market `0`. */
function eastmoneySecid(symbol) {
  const match = symbol.match(/^(sh|sz|bj)(\d{6})$/);
  if (!match) return null;
  return `${match[1] === "sh" ? "1" : "0"}.${match[2]}`;
}

/** Parse a Tencent/Eastmoney numeric field, treating `--`, `-` and blanks as missing. */
function toNumber(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (text === "" || text === "--" || text === "-") return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Like `toNumber`, but scales a raw unit into the panel's display unit. */
function toScaled(value, divisor) {
  const parsed = toNumber(value);
  return parsed === null ? null : parsed / divisor;
}

/** Decode a response body, falling back to UTF-8 when the code page is unavailable. */
function decodeBody(buffer, encoding) {
  try {
    return new TextDecoder(encoding).decode(buffer);
  } catch {
    return new TextDecoder("utf-8").decode(buffer);
  }
}

/** Fetch a quote endpoint as text, with a hard timeout. */
async function fetchText(url, { encoding = "utf-8", headers = {} } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buffer = await response.arrayBuffer();
    return decodeBody(buffer, encoding);
  } finally {
    clearTimeout(timer);
  }
}

/** Parse one `v_sh600519="1~贵州茅台~600519~..."` line into a quote record. */
function parseTencentLine(line) {
  const match = line.match(/^v_([A-Za-z0-9]+)="(.*)"$/);
  if (!match) return null;
  const symbol = match[1].toLowerCase();
  const fields = match[2].split("~");
  // Tencent's layout is positional; indices below are the documented ones.
  if (fields.length < 47) return null;
  return {
    symbol,
    code: fields[2] ?? "",
    name: fields[1] ?? "",
    price: toNumber(fields[3]),
    prevClose: toNumber(fields[4]),
    open: toNumber(fields[5]),
    change: toNumber(fields[31]),
    changePct: toNumber(fields[32]),
    high: toNumber(fields[33]),
    low: toNumber(fields[34]),
    volume: toNumber(fields[36]),
    amount: toNumber(fields[37]),
    turnover: toNumber(fields[38]),
    pe: toNumber(fields[39]),
    amplitude: toNumber(fields[43]),
    totalMv: toNumber(fields[45]),
    pb: toNumber(fields[46]),
    time: fields[30] ?? "",
  };
}

/** Parse a multi-line Tencent body into an array of quote records. */
function parseTencent(text, symbols) {
  const wanted = new Set(symbols);
  const quotes = [];
  for (const line of text.split(";")) {
    const quote = parseTencentLine(line.trim());
    if (quote && wanted.has(quote.symbol)) quotes.push(quote);
  }
  return quotes;
}

/** Parse an Eastmoney `ulist.np/get` JSON body into quote records. */
function parseEastmoney(text, symbols) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return [];
  }
  const rows = json && json.data && Array.isArray(json.data.diff) ? json.data.diff : [];
  const byCode = new Map();
  for (const row of rows) {
    if (row && typeof row.f12 === "string") byCode.set(row.f12, row);
  }
  const quotes = [];
  for (const symbol of symbols) {
    const code = symbol.slice(-6);
    const row = byCode.get(code);
    if (!row) continue;
    // A suspended or delisted symbol comes back with `-` for every price field;
    // leave it for the next source rather than emitting a hollow row.
    const price = toNumber(row.f2);
    if (price === null || price <= 0) continue;
    quotes.push({
      symbol,
      code: row.f12 ?? code,
      name: row.f14 ?? "",
      price,
      prevClose: toNumber(row.f18),
      open: toNumber(row.f17),
      change: toNumber(row.f4),
      changePct: toNumber(row.f3),
      high: toNumber(row.f15),
      low: toNumber(row.f16),
      // Eastmoney reports volume in 手, amount in 元 and market cap in 元.
      volume: toNumber(row.f5),
      amount: toScaled(row.f6, 1e4),
      turnover: toNumber(row.f8),
      pe: toNumber(row.f9),
      amplitude: toNumber(row.f7),
      totalMv: toScaled(row.f20, 1e8),
      pb: toNumber(row.f23),
      time: "",
    });
  }
  return quotes;
}

/** Parse a Sina `hq_str_sh600519="贵州茅台,..."` body into quote records. */
function parseSina(text, symbols) {
  const wanted = new Set(symbols);
  const quotes = [];
  for (const line of text.split(";")) {
    const match = line.trim().match(/^var hq_str_([a-z0-9]+)="(.*)"$/);
    if (!match) continue;
    const symbol = match[1].toLowerCase();
    if (!wanted.has(symbol)) continue;
    const fields = match[2].split(",");
    if (fields.length < 10) continue;
    const name = fields[0] ?? "";
    const prevClose = toNumber(fields[2]);
    const price = toNumber(fields[3]);
    if (price === null || price <= 0) continue;
    const change = prevClose === null ? null : price - prevClose;
    const changePct =
      prevClose === null || prevClose === 0 ? null : (change / prevClose) * 100;
    // Sina reports volume in 股 and amount in 元; it carries no PE / market cap.
    quotes.push({
      symbol,
      code: symbol.slice(-6),
      name,
      price,
      prevClose,
      open: toNumber(fields[1]),
      change,
      changePct,
      high: toNumber(fields[4]),
      low: toNumber(fields[5]),
      volume: toScaled(fields[8], 100),
      amount: toScaled(fields[9], 1e4),
      turnover: null,
      pe: null,
      amplitude: null,
      totalMv: null,
      pb: null,
      time:
        fields[30] && fields[31]
          ? `${String(fields[30]).replace(/-/g, "")}${String(fields[31]).replace(/:/g, "")}`
          : "",
    });
  }
  return quotes;
}

async function fetchEastmoney(symbols) {
  const secids = symbols.map(eastmoneySecid).filter(Boolean);
  if (secids.length === 0) throw new Error("无可用标的");
  return fetchText(
    `${EASTMONEY_QUOTE_URL}${secids.join(",")}&fields=${EASTMONEY_FIELDS}`,
    {
      encoding: "utf-8",
      headers: {
        "User-Agent": "Mozilla/5.0",
        Referer: "https://quote.eastmoney.com/",
      },
    },
  );
}

async function fetchTencent(symbols) {
  return fetchText(`${TENCENT_QUOTE_URL}${symbols.join(",")}`, { encoding: "gb18030" });
}

async function fetchSina(symbols) {
  return fetchText(`${SINA_QUOTE_URL}${symbols.join(",")}`, {
    encoding: "gb18030",
    headers: {
      "User-Agent": "Mozilla/5.0",
      Referer: "https://finance.sina.com.cn",
    },
  });
}

const SOURCES = [
  { id: "eastmoney", label: SOURCE_LABEL.eastmoney, fetch: fetchEastmoney, parse: parseEastmoney },
  { id: "tencent", label: SOURCE_LABEL.tencent, fetch: fetchTencent, parse: parseTencent },
  { id: "sina", label: SOURCE_LABEL.sina, fetch: fetchSina, parse: parseSina },
];

/**
 * Fetch a batch of symbols, degrading across sources.
 *
 * Sources are tried in order. Each source is asked only for the symbols the
 * earlier sources could not serve, so a partial outage never costs the symbols
 * the healthy feeds already answered. Returns the quotes (each tagged with its
 * `source`), the symbols no source could serve, and the per-source errors.
 */
async function fetchQuotes(symbols) {
  const bySymbol = new Map();
  const errors = [];

  for (const source of SOURCES) {
    const remaining = symbols.filter((symbol) => !bySymbol.has(symbol));
    if (remaining.length === 0) break;
    try {
      const text = await source.fetch(remaining);
      const quotes = source.parse(text, remaining);
      for (const quote of quotes) {
        if (quote && quote.symbol && !bySymbol.has(quote.symbol)) {
          bySymbol.set(quote.symbol, { ...quote, source: source.label });
        }
      }
    } catch (error) {
      errors.push(`${source.label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const quotes = symbols.map((symbol) => bySymbol.get(symbol)).filter(Boolean);
  const missing = symbols.filter((symbol) => !bySymbol.has(symbol));
  const used = [...new Set(quotes.map((quote) => quote.source))];
  return {
    quotes,
    missing,
    source: used.length <= 1 ? used[0] ?? null : "多源",
    errors,
  };
}

/** Read and normalise the `symbols` query parameter of an incoming request. */
function readSymbols(req) {
  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch {
    return [];
  }
  const raw = url.searchParams.get("symbols") ?? "";
  const seen = new Set();
  const symbols = [];
  for (const piece of raw.split(/[,;\s]+/)) {
    const symbol = normalizeSymbol(piece);
    if (symbol && !seen.has(symbol)) {
      seen.add(symbol);
      symbols.push(symbol);
    }
  }
  return symbols.slice(0, MAX_SYMBOLS);
}

function sendJson(res, status, payload) {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

export function apply(ctx) {
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "exact",
        path: ROUTE_PATH,
        handler: async (req, res) => {
          try {
            const symbols = readSymbols(req);
            if (symbols.length === 0) {
              sendJson(res, 400, { error: "缺少 symbols 参数" });
              return;
            }
            const { quotes, missing, source, errors } = await fetchQuotes(symbols);
            sendJson(res, 200, { quotes, missing, source, errors });
          } catch (error) {
            sendJson(res, 500, {
              error: error instanceof Error ? error.message : String(error),
            });
          }
        },
      }),
    "dsh-stock-panel: quotes route",
  );
}

export const inject = ["webServer"];
