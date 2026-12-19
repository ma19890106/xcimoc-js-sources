## 关于本仓库

本仓库 fork 自 [xyrlsz/xcimoc-js-sources](https://github.com/xyrlsz/xcimoc-js-sources)，
保留原仓库全部源脚本，在此基础上做了以下修复：

| 源 | type | 修复内容 | 版本 |
|---|---|---|---|
| 瓜子漫画 | 120 | 阅读页图片容器由 `.reader-images` 改为 `[data-reader-images]`，更新选择器并保留旧选择器兜底 | 1.0.2 → 1.0.3 |
| 拷贝漫画 | 26 | 状态测试固定用海贼王 cid，避免短篇合集被误判为失效（未改源脚本） | — |
| 漫画台 | 49 | 启用 WebView 渲染刷新图片 auth_key，parseImages 从渲染后 DOM 提取有效 URL | 1.0.1 → 1.0.2 |
| 优酷漫画 | 91 | 修复搜索结果 cid 提取（链接尾部斜杠导致空 cid），移除过时的 Cloudflare WebView 配置 | 1.0.1 → 1.0.2 |
| 动漫屋 | 5 | 章节列表容器由 `#chapterlistload > ul` 改为 `ul.detail-list-select > li > a.chapteritem`，更新选择器并保留旧结构兜底 | 1.0.5 → 1.0.6 |
| komiic | 106 | ①分类请求 `orderBy` 传空串导致 GraphQL 报错，改为默认 `DATE_UPDATED`；②`format` 解析加容错，避免宿主传入格式变化时抛异常导致分类无反应；③**默认线路改为 `komiic.cc`**（官方注明大陆用户访问 .cc 更稳定，.com 在大陆常不可达），并新增 `pickReachableLine()` 在 `init`/`initWhenParserCreate` 实测探测、不通自动切换并持久化——此前分类/搜索/详情/章节/图片等宿主请求使用静态 `baseUrl` 且无法回退，是「点搜索无反应」的根因；④封面 CDN 按线路改写（`public.komiic.com` ↔ `public.komiic.cc`） | 1.2.1 → 1.3.0 |
| YY漫画 | 111 | ①源缺少 `getCategories` 导致分类页不显示，补分类支持；②`format` 由相对路径改为完整 URL，避免宿主回退直连时请求失败 | 1.0.3 → 1.0.5 |

在 App 中使用时，源仓库地址请填：

https://raw.githubusercontent.com/ma19890106/xcimoc-js-sources/main

# XCimoc 动态漫画源仓库

XCimoc 的动态 JS 漫画源仓库。每个漫画源是一个独立的 `.js` 脚本（在 App 的
QuickJS 引擎中执行），通过 GitHub raw API 在线分发，**无需重新安装 APK** 即可
新增/更新漫画源。

## 目录结构

```
xcimoc-js-sources/
├── index.json          # 源清单（客户端据此增量下载）
├── source_sdk.js       # 源脚本 SDK（宿主能力 + 返回结构校验）
├── sources/
│   ├── manhuagui.js    # 每个文件对应一个源
│   ├── dm5.js
│   └── ...             
├── status/             # 漫画源可用性测试程序（Node，生成状态数据）
├── debug/              # 本地 WebUI 调试器（Node + Playwright 渲染）
├── docs/               # GitHub Pages 状态页（index.html + status.json）
├── scripts/            # 校验脚本（validate / smoke / check_*）
└── README.md
```

## 在 App 中使用（GitHub raw API）

1. 在 App「源管理」页右上角菜单中：
   - **源仓库地址**：填入 GitHub raw 根地址
     ```
     https://raw.githubusercontent.com/ma19890106/xcimoc-js-sources/main
     ```
   - **更新源**：客户端会请求 `…/main/index.json` 与各源脚本，校验后入库
2. 安装后源列表中会出现这些 JS 源；与内置源同 `type` 的 JS 源启用后**覆盖**内置实现

> 私有仓库无法通过 raw API 匿名访问；请使用公开仓库。

## 更新某个源

1. 修改 `sources/<源>.js`
2. 修改 `index.json` 中对应条目的 `version`（例如 `1.0.1`）
3. 提交并推送；客户端再次「更新源」即会增量拉取

## 新增一个源

1. 复制 `sources/manhuagui.js` 为模板，实现所需函数（脚本规范见主仓库
   `docs/js-source.md`）
2. 在 `index.json` 的 `sources` 数组追加一条：
   ```json
   { "type": 120, "title": "新源", "version": "1.0.0", "url": "sources/新源.js", "baseUrl": "https://example.com" }
   ```
3. 提交并推送

> `type` 必须唯一且 >0，并且要避免与其他源冲突。 

## 本地校验脚本

```bash
node scripts/validate.mjs   # 校验 index.json 与所有脚本的 SOURCE 元数据/必需函数
```

## 源可用性状态页

(仅供参考)

https://xyrlsz.github.io/xcimoc-js-sources/
