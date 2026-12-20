## 法律与版权声明

**请先读这一段。** 本仓库只存放 XCimoc 动态 JS 源适配脚本，用于让客户端能访问第三方站点的公开页面结构。

- **不托管任何内容**：仓库内没有漫画图片、章节正文或任何受版权保护的作品副本，只有解析网页结构的 JS 代码。所有内容均由第三方站点自行提供，本仓库不控制、不存储、不分发这些内容。
- **与站点无关联**：本仓库及作者与下列任何站点无隶属、授权或合作关系，脚本仅是对公开网页结构的技术适配，不表示对这些站点内容的背书。
- **用途限制**：仅供个人学习与技术研究使用。请勿用于商业用途、公开传播或任何违反所在地法律的场景。
- **支持正版**：如作品有正版渠道，请优先通过正版平台阅读。
- **权利方联系**：如果你是版权方或站点方，认为某个源脚本侵犯了你的权益，可在本仓库提 Issue 或直接联系仓库所有者，我会尽快移除相关条目。

> 免责声明本身不能替代法律判断。是否使用、如何使用这些源，请自行评估所在地法律；本仓库不对使用者的行为承担责任。

## 本人测试以下站点可以使用

动漫屋、腾讯动漫、漫画台、拷贝漫画、拷贝漫画Web、热辣漫画、包子漫画、读漫屋、komiic、咚漫漫画、优酷漫画、G社漫畫、YY漫画、漫本、漫画之家、瓜子漫画、漫画人、动漫嗨、动漫啦、极速漫画、看漫画、178漫画网、次元岛、知音漫客

> 仅为本人实测结果，网络环境、地区、时间不同可能失效；未列出的不代表不可用。

## 关于本仓库

本仓库 fork 自 [xyrlsz/xcimoc-js-sources](https://github.com/xyrlsz/xcimoc-js-sources)，
保留原仓库全部源脚本，在此基础上做了以下修复：

| 源 | type | 修复内容 | 版本 |
|---|---|---|---|
| 咚漫漫画 | 11 | 图片 Referer 由裸域名 `www.dongmanmanhua.cn` 改为完整 `https://www.dongmanmanhua.cn/`，修复图片 CDN 返回 403；修复后全链路实测通过（搜索/详情/58话/81图） | 1.0.0 → 1.0.1 |
| G社漫畫 | 108 | 章节页 `#chapcontent` 靠 JS 异步填充图片（getinfo API + decoder 解密），原 WebView 配置只开 `useWebParser` 未等待填充就抓 DOM 导致无图；补 `waitForSelector: '#chapcontent img[data-path]'` 等图片填充 + `autoScroll` 触发懒加载，`getImagesRequest` 补浏览器 UA + referer | 1.0.1 → 1.0.2 |
| 瓜子漫画 | 120 | 阅读页图片容器由 `.reader-images` 改为 `[data-reader-images]`，更新选择器并保留旧选择器兜底 | 1.0.2 → 1.0.3 |
| 拷贝漫画 | 26 | 状态测试固定用海贼王 cid，避免短篇合集被误判为失效；1.0.15 修「点下一话图片出不来」：图片解密正则去掉旧版 QuickJS 不支持的 dotAll(`s`) 标志改 `[\s\S]`、章节页坏响应时同步重试一次、解析失败每会话写一条日志供排查 | 1.0.14 → 1.0.15 |
| 漫画台 | 49 | 启用 WebView 渲染刷新图片 auth_key，parseImages 从渲染后 DOM 提取有效 URL | 1.0.1 → 1.0.2 |
| 优酷漫画 | 91 | 修复搜索结果 cid 提取（链接尾部斜杠导致空 cid）。后续针对偶发「解析错误」与加载慢逐项加固：详情/章节/搜索加 try-catch 兜底（坏响应不崩）；图片链路对齐 Venera——相对路径改拼主站 `m.ykmh.net`（原 CF 图床域名慢/易被拦）、图片阶段换 iPhone Safari UA、三层解析兜底；章节页偶发坏响应时同步 fetch 自动重试一次（仅在坏响应时触发，正常页不重试）；**CF cookie 持久化**——过验证后存 `cf_clearance` + 配套 UA，后续章节免挑战（真机验证：首次及后续均变快、不再弹解析错误）；1.0.8 加固图片兜底——全页 img 兜底层只收本站 `ykmh.net` 域名并过滤单图误抓，连续失败时写 state + 每会话一条日志供排查 | 1.0.1 → 1.0.8 |
| 动漫屋 | 5 | 对齐极速漫画的经验：章节补分组（连载/番外）并按组内倒序输出（原来整体反转会把组顺序也倒过来）；版权下架漫画简介显示「【本站已下架，请全网搜索】」；图片 Referer 三处统一为 m 域章节页（原来兜底是 www 域，图片 CDN 会 500）。搜索仍走原有 API 未改 | 1.0.6 → 1.0.7 |
| MangaBZ | 82 | 站点 2026 改版全链路重写：搜索 `.mh-item`→`.manga-item`、详情 `.detail-info-*`→`.detail-main-*`、章节 `#chapterlistload`→`.detail-list-item`、图片改 eval 解包 `newImgs`；搜索关键词 URL 编码。1.0.7 修 App 内看图失败：`getImagesRequest` 补浏览器 UA（站点对 UA 敏感——带 Android UA 返回 `newImgs` 完整图片直链，不带 UA/桌面 UA 返回旧签名页走 `chapterimage.ashx`+时间戳的 lazy 路径易失败），全源统一安卓 UA，图片请求带详情页 Referer；1.0.8 补分类：题材(10)+状态(连载/完结)+排序(人气/更新/上架)三维度，首页 HTML 渲染、后续页走 `mangabz.ashx` POST 分页；1.0.9 修章节顺序——站点原始已是倒序（最新在前），旧代码多 reverse 一次变成正序，去掉 reverse 与其他源保持一致 | 1.0.0 → 1.0.9 |
| 动漫啦 | 122 | **新增源**。站点 2026-10 改版 v3，按当前实测重写选择器；分类拆为题材/地区/状态三个独立下拉（站点不支持多维度叠加）；修 `getChapterRequest` 参数签名（宿主传 `(html, cid)`）导致的解析错误 | 新增 1.0.4 |
| 看漫画 | 124 | **新增源**。m.kanman.com，搜索/分类走 JSON API；详情服务端渲染；章节 `#js_chapter_list` 全量在 HTML（前端只显 20 条但源码全量），统一倒序输出；图片从内联 `chapter_img_list` 解包；分类含题材+排序两个维度（地区类 API 空数据，未做）。站点对部分版权漫画（如斗破苍穹）搜索返回 0 条，属站点资源缺失 | 1.0.1 |
| 178漫画网 | 125 | **新增源**。图源不稳定；分类含题材+状态（连载/完结）两个维度；auth_key 是静态签名、有有限时效，超过 48 小时即失效（刷新也拿不到新 key），简介与章节页显示「【图片已丢失，请全网搜索】」 | 1.0.2 |
| 次元岛 | 126 | **新增源**。ciyuandao.com（原 Cosplay啦，已改名），图集站：整本=1章；分类做到原版筛选程度（题材:不限/正片/私影/预告 + 排序:最新/精选/周榜/月榜/获赞数，可叠加）；图片为 OSS 图床不校验 Referer | 1.0.1 |
| 知音漫客 | 127 | m.zymk.cn，搜索/分类走 JSON API；分类含题材(23)+排序(人气/更新/热门/评分)两维度可叠加；章节服务端渲染、**统一倒序（最新在前）**；图片从 `__cr.init` 拼装。1.0.1 修复章节 path 缺 cid 前缀导致 App 打开图片解析错误（站点 href 是裸文件名 `56585.html`，须补成 `1966/56585.html`） | 1.0.1 |
| 极速漫画 | 123 | **新增源**。m.1kkk.com，与动漫屋同后端。搜索/分类/详情/章节/图片全链路实测通过；章节列表为服务端渲染（两种模板），**统一按倒序输出（最新在前）**；图片从 `eval(p,a,c,k,e,d)` 解包 `newImgs`，Referer 必须为 `m.1kkk.com`，1.0.3 起请求头、图片项、getHeader 三处统一用「当前章节页 URL」作 Referer（1.0.0 曾用首页 URL，个别章节出现首次加载失败需手动刷新）。**限制**：站点对部分漫画（如海贼王、一拳超人）屏蔽目录，1.0.2 起这类漫画简介显示「【本站已下架，请全网搜索】」；对较新章节有付费墙（需登录+次元币），脚本无法绕过 | 1.0.3 |
| komiic | 106 | 分类请求 `orderBy` 传空串导致 GraphQL 报错，改为默认 `DATE_UPDATED`；移除全部 `log()` 调试输出，消除分类页日志刷屏；默认线路改为 `komiic.cc`（国内可达），封面域名跟随线路（cc 用 `public.komiic.cc`，com 用 `public.komiic.com`），修复国内封面全裂图 | 1.2.1 → 1.3.3 |
| YY漫画 | 111 | ①源缺少 `getCategories` 导致分类页不显示，补分类支持；②分类补状态（連載中/完結）与排序（人氣/更新時間）两个维度，共题材/状态/排序三项（站点无地区维度）；③1.0.13 加固图片解包：`parseLazy` 用带 try-catch 的 `evalDecryptVar` + 结果校验，解包失败时用同步 `fetch` 自动重试一次 chapterimage.ashx（脚本自恢复，无需手动刷新），偶发坏响应不再弹「解析错误」 | 1.0.3 → 1.0.13 |
| vomic漫 | 110 | 站点改版 Next.js 后全面重写解析：搜索/分类选择器 `div.justify-between > a` 失效（命中 0），改 `a[href^="/detail/"]` 取卡片；详情字段改从 `div.page` 提取（标题取 `<title>`、封面 `div.cover-img img`、作者/简介按文案、标签 `a[href^="/so/cate/"]`）；章节列表不再在 DOM，改从 RSC flight 数据 `\"list\":[{id,name,group_name}]` 正则提取，链接 `/chapter/{cid}/{id}`，保留 DOM 兜底。**注意**：图片需登录账号（未登录站点不渲染图片），部分漫画站点本身无章节（如时间海 109567），验证用 58408 海之绮士团 | 1.1.0 → 1.2.0 |

在 App 中使用时，源仓库地址请填：

https://raw.githubusercontent.com/ma19890106/xcimoc-js-sources/main

> **国内直连（无代理）更新失败？** `raw.githubusercontent.com` 在大陆直连经常不通，
> 改用 CDN 镜像即可（内容与上面完全一致）：
> `https://cdn.jsdelivr.net/gh/ma19890106/xcimoc-js-sources@main`
>
> **注意：不要用 `fastly.jsdelivr.net`** —— 它是独立缓存节点，会长期卡在旧版清单，
> 导致新源/新版本一直拉不到。只认 `cdn.jsdelivr.net`（不带 fastly 前缀）。
>
> jsdelivr 有缓存，刚推送的新版本可能要等几分钟才同步；若更新后版本号没变，
> 过几分钟再更新一次即可。
>
> 国内直连也可以用这个订阅地址（无需代理）：
> `https://gh-proxy.com/https://raw.githubusercontent.com/ma19890106/xcimoc-js-sources/main`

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
