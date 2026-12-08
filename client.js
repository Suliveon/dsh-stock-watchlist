/**
 * Client half of the dsh-stock-panel bundle.
 *
 * Registers two slots:
 *  - `sidebar.panellist`: the 「股票」 icon in the left sidebar. Its `id` is the
 *    panel key the shell selects in `main` when the icon is clicked.
 *  - `main`: the watchlist view rendered in the central panel for that key.
 *
 * Quote data comes from the Host route served by index.js.
 */
window.__ModuleLoader__.load({
  id: "dsh-stock-watchlist",
  factory(require) {
    const React = require("react");
    const h = React.createElement;

    /** Panel id shared by the sidebar entry and its `main` page. */
    const PANEL_ID = "dsh-stock-watchlist.watchlist";
    const ROUTE = "/plugins/dsh-stock-watchlist/quotes";
    const STORAGE_KEY = "dsh-stock-watchlist.watchlist";
    const REFRESH_MS = 30000;
    const DEFAULT_WATCHLIST = ["sh600519", "sz300750", "sh601318", "sz002594", "sh600036"];

    const LABELS = {
      zh: {
        title: "股票",
        subtitle: "自选股实时行情",
        add: "添加",
        placeholder: "代码，如 600519 或 sh600519",
        refresh: "刷新",
        remove: "移除",
        empty: "自选股为空，输入代码后点「添加」。",
        loading: "行情加载中…",
        error: "行情加载失败",
        retry: "重试",
        unknown: "—",
        updated: "更新于 ",
        dataSource: "数据源",
        columns: {
          name: "名称",
          price: "现价",
          pct: "涨跌幅",
          change: "涨跌额",
          open: "开盘",
          high: "最高",
          low: "最低",
          volume: "成交量",
          amount: "成交额",
          turnover: "换手",
          pe: "市盈",
          mv: "总市值",
        },
      },
      en: {
        title: "Stocks",
        subtitle: "Watchlist quotes",
        add: "Add",
        placeholder: "Code, e.g. 600519 or sh600519",
        refresh: "Refresh",
        remove: "Remove",
        empty: "Your watchlist is empty. Enter a code and press Add.",
        loading: "Loading quotes…",
        error: "Failed to load quotes",
        retry: "Retry",
        unknown: "—",
        updated: "Updated ",
        dataSource: "Source",
        columns: {
          name: "Name",
          price: "Last",
          pct: "Chg %",
          change: "Chg",
          open: "Open",
          high: "High",
          low: "Low",
          volume: "Volume",
          amount: "Turnover",
          turnover: "Turnover rate",
          pe: "P/E",
          mv: "Market cap",
        },
      },
    };

    const STYLE = `
.ssp-page{height:100%;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;padding:16px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px}
.ssp-head{display:flex;align-items:center;gap:10px;min-height:24px}
.ssp-title{font-size:14px;font-weight:600;line-height:1.2}
.ssp-sub{font-size:12px;color:var(--dsw-alias-label-secondary)}
.ssp-spacer{flex:1}
.ssp-btn{appearance:none;border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:6px;padding:5px 10px;font-size:12px;cursor:pointer;line-height:1.4}
.ssp-btn:hover{background:var(--dsw-alias-bg-layer-2)}
.ssp-btn:disabled{opacity:.5;cursor:default}
.ssp-add{display:flex;gap:8px}
.ssp-input{flex:1;min-width:0;box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:6px;padding:5px 10px;font-size:12px;outline:none}
.ssp-input:focus{border-color:var(--dsw-alias-brand-primary)}
.ssp-scroll{flex:1;min-height:0;overflow:auto}
.ssp-table{width:100%;border-collapse:collapse;white-space:nowrap}
.ssp-th{position:sticky;top:0;background:var(--dsw-alias-bg-base);text-align:right;padding:6px 8px;color:var(--dsw-alias-label-secondary);font-weight:500;border-bottom:.5px solid var(--dsw-alias-border-l1);z-index:1}
.ssp-th.ssp-left{text-align:left}
.ssp-td{padding:7px 8px;border-bottom:.5px solid var(--dsw-alias-border-l1);text-align:right}
.ssp-td.ssp-left{text-align:left}
.ssp-name{font-weight:500}
.ssp-code{color:var(--dsw-alias-label-secondary);font-size:11px}
.ssp-up{color:var(--dsw-alias-state-error-primary)}
.ssp-down{color:var(--dsw-alias-state-success-primary)}
.ssp-flat{color:var(--dsw-alias-label-secondary)}
.ssp-msg{padding:28px 16px;text-align:center;color:var(--dsw-alias-label-secondary)}
.ssp-foot{font-size:11px;color:var(--dsw-alias-label-secondary);text-align:right}
.ssp-err{color:var(--dsw-alias-state-error-primary)}
`;

    /** Mirror of the Host normaliser so the UI can validate input before sending. */
    function normalizeSymbol(input) {
      const raw = String(input ?? "").trim().toUpperCase();
      const match = raw.match(/^(SH|SZ|BJ)?(\d{6})$/);
      if (!match) return null;
      const [, prefix, code] = match;
      if (prefix) return `${prefix}${code}`.toLowerCase();
      if (code.startsWith("920") || code[0] === "4" || code[0] === "8") return "bj" + code;
      if (code[0] === "6" || code[0] === "5" || code[0] === "9") return "sh" + code;
      return "sz" + code;
    }

    function langOf(locale) {
      if (!locale) return "zh";
      const id = locale.id ?? locale.language ?? locale.locale ?? "";
      return String(id).toLowerCase().startsWith("en") ? "en" : "zh";
    }

    function loadWatchlist() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const symbols = parsed.filter((item) => typeof item === "string");
            if (symbols.length > 0) return symbols;
          }
        }
      } catch {
        /* fall through to the default list */
      }
      return [...DEFAULT_WATCHLIST];
    }

    function saveWatchlist(symbols) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(symbols));
      } catch {
        /* storage may be unavailable; the in-memory list still works */
      }
    }

    async function fetchQuotes(symbols, signal) {
      const response = await fetch(`${ROUTE}?symbols=${encodeURIComponent(symbols.join(","))}`, {
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || `请求失败（HTTP ${response.status}）`);
      }
      return payload;
    }

    function StockIcon(props) {
      const size = props.size ?? 16;
      return h(
        "svg",
        {
          viewBox: "0 0 24 24",
          width: size,
          height: size,
          "aria-hidden": true,
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.7,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        },
        h("path", { d: "M4 19h16" }),
        h("path", { d: "M5 15.5l4.2-5.4 3 3.2 4.3-6.1 3.5 5" }),
        h("circle", { cx: 9.2, cy: 10.1, r: 1.15, fill: "currentColor", stroke: "none" }),
        h("circle", { cx: 12.2, cy: 13.3, r: 1.15, fill: "currentColor", stroke: "none" }),
        h("circle", { cx: 16.5, cy: 7.4, r: 1.15, fill: "currentColor", stroke: "none" }),
      );
    }

    function directionClass(changePct) {
      if (changePct === null || changePct === undefined) return "ssp-flat";
      if (changePct > 0) return "ssp-up";
      if (changePct < 0) return "ssp-down";
      return "ssp-flat";
    }

    function StockPage(props) {
      const lang = langOf(props.locale);
      const t = LABELS[lang] ?? LABELS.zh;
      const [symbols, setSymbols] = React.useState(loadWatchlist);
      const [quotes, setQuotes] = React.useState([]);
      const [missing, setMissing] = React.useState([]);
      const [status, setStatus] = React.useState("loading");
      const [error, setError] = React.useState("");
      const [draft, setDraft] = React.useState("");
      const [updatedAt, setUpdatedAt] = React.useState("");
      const [source, setSource] = React.useState("");

      const load = React.useCallback(
        async (signal) => {
          setStatus("loading");
          try {
            const payload = await fetchQuotes(symbols, signal);
            setQuotes(Array.isArray(payload.quotes) ? payload.quotes : []);
            setMissing(Array.isArray(payload.missing) ? payload.missing : []);
            setSource(typeof payload.source === "string" ? payload.source : "");
            setStatus("ready");
            setError("");
            setUpdatedAt(new Date().toLocaleTimeString(lang === "en" ? "en-GB" : "zh-CN"));
          } catch (err) {
            if (err && err.name === "AbortError") return;
            setStatus("error");
            setError(err instanceof Error ? err.message : String(err));
          }
        },
        [symbols, lang],
      );

      React.useEffect(() => {
        const controller = new AbortController();
        load(controller.signal);
        const timer = window.setInterval(() => load(controller.signal), REFRESH_MS);
        return () => {
          controller.abort();
          window.clearInterval(timer);
        };
      }, [load]);

      function addSymbol() {
        const symbol = normalizeSymbol(draft);
        if (!symbol) return;
        setSymbols((prev) => {
          const next = prev.includes(symbol) ? prev : [...prev, symbol];
          saveWatchlist(next);
          return next;
        });
        setDraft("");
      }

      function removeSymbol(symbol) {
        setSymbols((prev) => {
          const next = prev.filter((item) => item !== symbol);
          saveWatchlist(next);
          return next;
        });
      }

      const bySymbol = new Map(quotes.map((quote) => [quote.symbol, quote]));
      const rows = symbols.map((symbol) => bySymbol.get(symbol));

      return h(
        "div",
        { className: "ssp-page" },
        h(
          "div",
          { className: "ssp-head" },
          h("span", { className: "ssp-title" }, t.title),
          h("span", { className: "ssp-sub" }, t.subtitle),
          h("span", { className: "ssp-spacer" }),
          h(
            "button",
            {
              className: "ssp-btn",
              type: "button",
              onClick: () => load(),
              disabled: status === "loading",
            },
            t.refresh,
          ),
        ),
        h(
          "div",
          { className: "ssp-add" },
          h("input", {
            className: "ssp-input",
            type: "text",
            value: draft,
            placeholder: t.placeholder,
            onChange: (event) => setDraft(event.target.value),
            onKeyDown: (event) => {
              if (event.key === "Enter") addSymbol();
            },
          }),
          h(
            "button",
            { className: "ssp-btn", type: "button", onClick: addSymbol },
            t.add,
          ),
        ),
        h(
          "div",
          { className: "ssp-scroll" },
          status === "loading" && rows.length === 0
            ? h("div", { className: "ssp-msg" }, t.loading)
            : status === "error"
              ? h(
                  "div",
                  { className: "ssp-msg ssp-err" },
                  `${t.error}：${error}`,
                  h(
                    "div",
                    { style: { marginTop: "10px" } },
                    h(
                      "button",
                      { className: "ssp-btn", type: "button", onClick: () => load() },
                      t.retry,
                    ),
                  ),
                )
              : symbols.length === 0
                ? h("div", { className: "ssp-msg" }, t.empty)
                : h(
                    "table",
                    { className: "ssp-table" },
                    h(
                      "thead",
                      null,
                      h(
                        "tr",
                        null,
                        h("th", { className: "ssp-th ssp-left" }, t.columns.name),
                        h("th", { className: "ssp-th" }, t.columns.price),
                        h("th", { className: "ssp-th" }, t.columns.pct),
                        h("th", { className: "ssp-th" }, t.columns.change),
                        h("th", { className: "ssp-th" }, t.columns.open),
                        h("th", { className: "ssp-th" }, t.columns.high),
                        h("th", { className: "ssp-th" }, t.columns.low),
                        h("th", { className: "ssp-th" }, t.columns.volume),
                        h("th", { className: "ssp-th" }, t.columns.amount),
                        h("th", { className: "ssp-th" }, t.columns.turnover),
                        h("th", { className: "ssp-th" }, t.columns.pe),
                        h("th", { className: "ssp-th" }, t.columns.mv),
                        h("th", { className: "ssp-th" }, ""),
                      ),
                    ),
                    h(
                      "tbody",
                      null,
                      rows.map((quote, index) => {
                        const symbol = symbols[index];
                        if (!quote) {
                          return h(
                            "tr",
                            { key: symbol },
                            h("td", { className: "ssp-td ssp-left" }, symbol),
                            ...Array.from({ length: 11 }, () =>
                              h("td", { className: "ssp-td" }, t.unknown),
                            ),
                            h(
                              "td",
                              { className: "ssp-td" },
                              h(
                                "button",
                                {
                                  className: "ssp-btn",
                                  type: "button",
                                  onClick: () => removeSymbol(symbol),
                                },
                                t.remove,
                              ),
                            ),
                          );
                        }
                        const cls = directionClass(quote.changePct);
                        const volume =
                          quote.volume === null || quote.volume === undefined
                            ? t.unknown
                            : quote.volume >= 10000
                              ? `${(quote.volume / 10000).toFixed(2)}万手`
                              : `${quote.volume}手`;
                        const amount =
                          quote.amount === null || quote.amount === undefined
                            ? t.unknown
                            : quote.amount >= 10000
                              ? `${(quote.amount / 10000).toFixed(2)}亿`
                              : `${quote.amount.toFixed(0)}万`;
                        const mv =
                          quote.totalMv === null || quote.totalMv === undefined
                            ? t.unknown
                            : quote.totalMv >= 10000
                              ? `${(quote.totalMv / 10000).toFixed(2)}万亿`
                              : `${quote.totalMv.toFixed(2)}亿`;
                        const text = (value, digits = 2) =>
                          value === null || value === undefined ? t.unknown : value.toFixed(digits);
                        return h(
                          "tr",
                          { key: symbol },
                          h(
                            "td",
                            { className: "ssp-td ssp-left" },
                            h("div", { className: "ssp-name" }, quote.name || symbol),
                            h("div", { className: "ssp-code" }, `${quote.code || symbol}`),
                          ),
                          h("td", { className: `ssp-td ${cls}` }, text(quote.price)),
                          h(
                            "td",
                            { className: `ssp-td ${cls}` },
                            quote.changePct === null || quote.changePct === undefined
                              ? t.unknown
                              : `${quote.changePct > 0 ? "+" : ""}${quote.changePct.toFixed(2)}%`,
                          ),
                          h("td", { className: `ssp-td ${cls}` }, text(quote.change)),
                          h("td", { className: "ssp-td" }, text(quote.open)),
                          h("td", { className: "ssp-td" }, text(quote.high)),
                          h("td", { className: "ssp-td" }, text(quote.low)),
                          h("td", { className: "ssp-td" }, volume),
                          h("td", { className: "ssp-td" }, amount),
                          h("td", { className: "ssp-td" }, text(quote.turnover)),
                          h("td", { className: "ssp-td" }, text(quote.pe)),
                          h("td", { className: "ssp-td" }, mv),
                          h(
                            "td",
                            { className: "ssp-td" },
                            h(
                              "button",
                              {
                                className: "ssp-btn",
                                type: "button",
                                onClick: () => removeSymbol(symbol),
                              },
                              t.remove,
                            ),
                          ),
                        );
                      }),
                    ),
                  ),
        ),
        missing.length > 0
          ? h(
              "div",
              { className: "ssp-foot ssp-err" },
              `${t.error}：${missing.join("、")}`,
            )
          : null,
        source
          ? h("div", { className: "ssp-foot" }, `${t.dataSource}：${source}`)
          : null,
        updatedAt
          ? h("div", { className: "ssp-foot" }, `${t.updated}${updatedAt}`)
          : null,
      );
    }

    return {
      inject: ["slots", "locale"],
      apply(ctx) {
        const locale = ctx.get("locale");
        const label = () => (langOf(locale) === "en" ? "Stocks" : "股票");

        ctx.effect(
          () => {
            const style = document.createElement("style");
            style.dataset.plugin = "dsh-stock-watchlist";
            style.textContent = STYLE;
            document.head.appendChild(style);
            return () => style.remove();
          },
          "dsh-stock-panel: styles",
        );

        ctx.slots.inject(
          "main",
          () =>
            ctx.slots.register(
              {
                name: "main",
                key: PANEL_ID,
                inject: () => ({ locale }),
              },
              StockPage,
            ),
        );

        ctx.slots.inject(
          "sidebar.panellist",
          () =>
            ctx.slots.register(
              {
                name: "sidebar.panellist",
                id: PANEL_ID,
                order: 15,
                label,
              },
              StockIcon,
            ),
        );
      },
    };
  },
});
