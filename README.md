# dsh-stock-watchlist

DSH 插件：在桌面侧边栏注册「股票」入口，点击即可查看自选股实时行情。

## 功能

- **侧边栏入口**：注册 `sidebar.panellist` 图标，点击后主区切换到自选股面板。
- **自选股**：输入 6 位代码（`600519`）或带前缀代码（`sh600519`、`sz300750`、`bj920000`）添加，
  可逐只移除；列表保存在浏览器 `localStorage`，刷新后仍在。
- **行情字段**：现价、涨跌幅、涨跌额、开高低、成交量、成交额、换手、市盈、总市值。
- **自动刷新**：默认每 30 秒刷新一次，也可手动点「刷新」。
- **多源降级**：行情按 **东方财富 → 腾讯 → 新浪** 顺序逐标的降级取数，单一接口失效不会让
  整个列表空白；每条行情标注实际应答的数据源，面板底部显示本次来源。

## 数据源

全部为免费公开接口，**无需任何 API Key**：

| 优先级 | 数据源 | 覆盖字段 |
| --- | --- | --- |
| 1 | 东方财富 `push2` | 现价/涨跌幅/开高低/成交量/成交额/换手/市盈/市净/振幅/总市值 |
| 2 | 腾讯 `qt.gtimg.cn` | 同上 |
| 3 | 新浪 `hq.sinajs.cn` | 现价/涨跌幅/开高低/成交量/成交额（无市盈、总市值） |

非交易时段返回最近一次收盘/集合竞价数据，盘中为实时快照。数据为快照，可能延迟，
面板仅供查看，不构成投资建议。

## 组成

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 半边：注册 `/plugins/dsh-stock-watchlist/quotes` 路由，多源降级取数并解析。 |
| `client.js` | Client 半边：注册 `sidebar.panellist` 图标与 `main` 面板，渲染自选股行情表。 |
| `cordis.patch.yml` | 补丁：插入 `stock-watchlist` 行。 |
| `locale/*.json` | 插件管理页的标题、描述与详情文档路径。 |
| `icon.svg` | 插件图标。 |
| `docs/DETAIL.md`、`docs/preview.svg` | 详情页文档与预览图。 |

## 开发与安装

在工作区直接开发，然后用 `plugin_manager` 的 `install_bundle` 以本目录为 `target` 安装：

```
plugin_manager action=install_bundle target=C:\DSH\dsh-stock-watchlist
```

安装后在 **插件** 页面确认行已出现并启用，刷新页面后侧边栏即出现「股票」入口。

## 验证

- Host 路由：`curl "http://127.0.0.1:10558/plugins/dsh-stock-watchlist/quotes?symbols=sh600519"`
- 侧边栏注册：`cordis_inspect_query` 查询 Client `Slots.listSubTree` 的 `sidebar.panellist` 与 `main`。

详见 `docs/DETAIL.md`。

## 发布到插件市场

本插件遵循 DSH 的 `dsh.bundle` 清单，可用 `dsh plugin add dsh-stock-watchlist` 安装。
市场（dshmarket）的插件列表来自精选列表
[awesome-dsh-plugin/awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)：
在该仓库提 PR、在列表里加一条条目，站点与市场会自动收录。
