const mHost = 'https://m.ykmh.net/';
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
// 对齐 Venera ykmh.js：章节页/图片阶段用 iPhone Safari UA（该 UA 下站点图片链路更稳）
const IMG_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1';
// 详情/搜索阶段恢复到 1.0.9 唯一真机没报错的那套：UA + referer，不带 cookie、不加额外头。
// 1.1.0~1.1.2 分别试过带 cookie / Chrome120 完整头，均无效，故回退到该基线。

// 章节页 URL 缓存：getImagesRequest 时记下，parseImages 解包失败时用同步 fetch 重取一次。
// 宿主每次方法调用都新建 QuickJS 引擎，模块级变量无法跨调用传递；
// setState/getState 由 JsHost.INSTANCE 单例持有，跨引擎共享，重试分支才真正生效。
var LAST_IMG_URL_KEY = 'ykmh_last_images_url';
function lastImagesUrl() {
    try { return getState(LAST_IMG_URL_KEY, '') || ''; } catch (e) { return ''; }
}

// CF cookie 持久化：对齐 Venera —— 过验证后 cf_clearance 绑定 UA，
// 后续请求必须带同一个 cookie + 同一个 UA 才能免挑战。存到 setState（按源隔离、跨调用持久）。
var CF_COOKIE_KEY = 'ykmh_cf_cookie';
var CF_UA_KEY = 'ykmh_cf_ua';

// 从 setCookie 数组里提取 cf_clearance（也可能有 __cf_bm 等，一起收）
function collectCfCookie(setCookieArr) {
    var parts = [];
    if (!setCookieArr || !setCookieArr.length) return '';
    for (var i = 0; i < setCookieArr.length; i++) {
        var h = String(setCookieArr[i] || '');
        var nv = h.split(';')[0].trim();
        var eq = nv.indexOf('=');
        if (eq <= 0) continue;
        var k = nv.substring(0, eq).trim();
        if (/^(cf_clearance|__cf_bm|_cfuvid)$/.test(k)) parts.push(nv);
    }
    return parts.join('; ');
}

// 带上已保存的 CF cookie + 对应 UA（对齐 Venera：cookie 与 UA 必须配套）。
// defaultUa：无 cookie 时用的 UA（图片阶段 IMG_UA，详情/搜索阶段 UA）。
// 一旦有 cookie，强制改用保存时那个 UA——cf_clearance 绑定 UA，换 UA 会被重新挑战。
function cfHeaders(defaultUa) {
    var h = { referer: mHost, 'user-agent': defaultUa || IMG_UA };
    var ck = getState(CF_COOKIE_KEY, '');
    var savedUa = getState(CF_UA_KEY, '');
    if (ck) {
        h['cookie'] = ck;
        // cf_clearance 绑定 UA，必须用保存时那个 UA
        if (savedUa) h['user-agent'] = savedUa;
    }
    return h;
}

// 从一次响应里尝试保存 CF cookie（若响应给了的话）
function saveCfCookie(resp) {
    if (!resp || !resp.setCookie || !resp.setCookie.length) return;
    var ck = collectCfCookie(resp.setCookie);
    if (ck) {
        setState(CF_COOKIE_KEY, ck);
        setState(CF_UA_KEY, (resp && resp._ua) || IMG_UA);
        return ck;
    }
    return;
}

// 失败信号：解析失败时写一次 state + 每会话最多一条日志（避免分类页那种刷屏）。
// 日志不含 cookie，仅含阶段与 URL 片段，便于真机出问题时定位是哪一层掉的。
var FAIL_KEY = 'ykmh_last_fail';
var _failLogged = false;
function recordFail(stage, url) {
    var snippet = String(url || '').replace(/^https?:\/\/[^\/]+/, '').slice(0, 120);
    try {
        setState(FAIL_KEY, JSON.stringify({ t: Date.now(), stage: stage, url: snippet }));
    } catch (e) { }
    if (!_failLogged) {
        _failLogged = true;
        try { log('[ykmh] 图片解析失败 stage=' + stage + ' url=' + snippet); } catch (e) { }
    }
    // 仅失败时弹一条屏幕提示，正常阅读不打扰；真机复现时截屏即可定位
    try { showToast('[ykmh] 图片失败 ' + stage + ' ' + snippet); } catch (e) { }
}

// CF 拦截页检测：搜索/详情/章节撞到 Cloudflare 时会返回空列表并让宿主弹「解析错误」。
// 这里只弹一条屏幕提示，不改请求头也不重试（1.1.0 曾动头导致连续误判，已回退基线）。
var CF_BLOCK_RE = /Just a moment|Attention Required|cf-browser-verification|challenges\.cloudflare|Connect Error|访问验证|安全验证|error code: (1006|1020|1010|1015)/i;
function cfToast(stage, html) {
    if (!CF_BLOCK_RE.test(String(html || '').slice(0, 3000))) return false;
    try { showToast('[ykmh] ' + stage + ' 被CF拦截'); } catch (e) { }
    return true;
}

// 本站图片域名：主站 + 已知图床（Venera 用 js.haotuyk.top）。排除广告/推荐位外链。
function isSiteImage(u) {
    var host = String(u || '').replace(/^https?:\/\//i, '').split('/')[0].split(':')[0].toLowerCase();
    return host === 'ykmh.net' || /\.ykmh\.net$/.test(host) || host === 'haotuyk.top' || /\.haotuyk\.top$/.test(host);
}

var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 91,
            title: '优酷漫画',
            baseUrl: 'https://m.ykmh.net/',
            hosts: ['m.ykmh.net'],
            cidRegex: 'manhua/(\\w.+)'
        });
    }

    getSearchRequest(keyword, page) {
        if (page !== 1) return null;
        return {
            url: mHost + 'search/?keywords=' + keyword + '&page=' + page,
            headers: { referer: mHost + '/', 'user-agent': UA }
        };
    }

    parseSearch(html, page) {
        cfToast('搜索', html);
        var list = [];
        // 兜底：CF 拦截页/坏响应时 DOM 节点缺失，逐项 try-catch 避免抛异常弹「解析错误」
        try {
            var body = DOM(html);
            var nodes = body.select('#update_list > div.UpdateList > div');
            for (var i = 0; i < nodes.length; i++) {
                var node = nodes[i];
                try {
                    var titleNs = node.select('div.itemTxt > a');
                    if (!titleNs.length) continue;
                    var href = titleNs[0].href() || '';
                    // 详情页链接形如 /manhua/{cid}/，尾部带斜杠，需先去掉再取最后一段
                    var cidMatch = /\/manhua\/([^/]+)/.exec(href);
                    var cid = cidMatch ? cidMatch[1] : href.replace(/\/+$/, '').split('/').pop();
                    if (!cid) continue;
                    list.push({
                        cid: cid,
                        title: titleNs[0].text(),
                        cover: node.attr('div.itemImg > a > img', 'src'),
                        update: node.text('p.txtItme > span.date'),
                        author: node.text('p > a')
                    });
                } catch (e) { /* 单条异常，跳过 */ }
            }
        } catch (e) { /* 整体异常，返回已解析列表或空列表 */ }
        return list;
    }

    getUrl(cid) {
        return mHost + 'manhua/' + cid + '/';
    }

    getInfoRequest(cid) {
        return {
            url: mHost + 'manhua/' + cid + '/',
            headers: { referer: mHost + '/', 'user-agent': UA }
        };
    }

    parseInfo(html, cid) {
        cfToast('详情', html);
        // 兜底：站点偶发返回 CF 拦截页/半截 HTML，节点缺失时不能抛异常，
        // 否则宿主弹「解析错误」。异常时返回带 cid 的安全对象，不崩整页。
        var body = DOM(html);
        var info = null;
        var coverEls = [];
        var txtItme = '';
        try {
            info = body.select('div.Introduct_Sub')[0];
            if (info) {
                coverEls = info.select('div#Cover > *');
                txtItme = info.text('p.txtItme') || '';
            }
        } catch (e) { /* 节点缺失/异常响应，走兜底 */ }
        return {
            title: (body.text('div#comicName') || cid || ''),
            cover: coverEls.length ? coverEls[0].src() : '',
            update: (info ? (info.text('p.txtItme > span.date') || '') : ''),
            author: txtItme,
            intro: (body.text('p#full-des') || '').replace('展开', ''),
            finish: String(txtItme).indexOf('完结') >= 0
        };
    }

    parseChapter(html, comicJson) {
        cfToast('章节', html);
        var s = String(html || '');
        var list = [];
        var seen = {};
        // 章节链接去重并统一成裸路径（去掉域名与前导斜杠），getImagesRequest 会拼回主站。
        function add(path, title, group) {
            path = String(path || '').replace(/^https?:\/\/[^\/]+/, '').replace(/^\//, '');
            if (!path || seen[path]) return;
            seen[path] = 1;
            list.push({ title: String(title || '').trim() || path, path: path, group: group || '' });
        }
        // 第一层：1.0.9 原样——唯一真机没报错的路径，保持最优先。
        // 站点若仍是老结构，这里就命中，行为与当初完全一致。
        try {
            var body = DOM(html);
            var types = body.select('div.comic-chapters > div > div > span.Title');
            var groups = body.select('div.chapter-body');
            for (var j = 0; j < types.length; j++) {
                var group = groups[j];
                if (!group) continue;
                try {
                    var type = types[j].text();
                    var nodes = group.select('div.chapter-warp ul.Drama > li > a');
                    for (var i = 0; i < nodes.length; i++) add(nodes[i].href() || '', nodes[i].text(), type);
                } catch (e) { /* 单组异常，跳过不影响其他组 */ }
            }
        } catch (e) { /* 整体异常，走下一层 */ }
        // 第二层：对齐 Venera 现行结构（ul#chapter-list-N + span.Title），站点改版后接住。
        if (!list.length) {
            try {
                var groupRe = /<span class="Title">([^<]+)<\/span>[\s\S]*?<ul id="chapter-list-(\d+)"[^>]*>([\s\S]*?)<\/ul>/g;
                var gm;
                while ((gm = groupRe.exec(s)) !== null) {
                    var g = String(gm[1]).trim();
                    var itemRe = /<li>\s*<a href="([^"]+)"[^>]*>\s*<span>([^<]+)<\/span>\s*<\/a>\s*<\/li>/g;
                    var im;
                    while ((im = itemRe.exec(gm[3])) !== null) add(im[1], im[2], g === '连载列表' ? '' : g);
                }
            } catch (e) { /* 结构不匹配，走下一层 */ }
        }
        // 第三层：不分分组的扁平结构兜底（站点偶尔去掉分组容器）
        if (!list.length) {
            try {
                var flatRe = /<li>\s*<a href="([^"]+)"[^>]*>\s*<span>([^<]+)<\/span>\s*<\/a>\s*<\/li>/g;
                var fm;
                while ((fm = flatRe.exec(s)) !== null) add(fm[1], fm[2], '');
            } catch (e) { /* 走下一层 */ }
        }
        // 第四层：最宽松兜底——不依赖任何容器/标签结构，直接抓所有指向章节页的链接。
        // 章节页形如 /manhua/{cid}/{数字}.html，详情自己（/manhua/{cid}/）不带 .html 不会被误收。
        // 只要详情 HTML 里有章节链接，这层就能解出，避免宿主弹「解析错误」。
        if (!list.length) {
            try {
                var linkRe = /<a\b[^>]*href="([^"]*\/manhua\/[^"]+\.html[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
                var lm;
                while ((lm = linkRe.exec(s)) !== null) {
                    var txt = String(lm[2]).replace(/<[^>]+>/g, '').trim();
                    add(lm[1], txt, '');
                }
            } catch (e) { /* 安全返回已解析列表 */ }
        }
        return list;
    }

    getImagesRequest(cid, path) {
        var url = mHost + path;
        try { setState(LAST_IMG_URL_KEY, url); } catch (e) { }
        // 用干净头（不带 CF cookie）+ iPhone Safari UA，对齐详情/搜索去 cookie 后稳定那套。
        // 过期的 cf_clearance 会让 CF 每次挑战 → 坏响应 → parseImages 走同步 fetch 重试 → 卡很久。
        // 带 cookie 的版本保留在 parseImages 的同步重试里兜底。
        return { url: url, headers: { referer: mHost, 'user-agent': IMG_UA } };
    }

    parseImages(html) {
        // 对齐 Venera ykmh.js：相对路径一律拼主站 m.ykmh.net，不用 pageImage 里的 CF 图床域名
        // （图床域名是 Cloudflare，国内直连慢/易被拦；主站同域更快更稳）。
        function full(u) {
            u = String(u || '').trim();
            if (!u) return '';
            if (u.indexOf('http') === 0) return u;
            if (u.indexOf('//') === 0) return 'https:' + u;
            return mHost.replace(/\/$/, '') + (u.indexOf('/') === 0 ? u : '/' + u);
        }
        // 图片请求必须带 CF cookie + 配套 UA：章节页过了验证拿到 cf_clearance，
        // 但图片是宿主图片加载器单独发的裸请求，不带 cookie 就会撞 CF 挑战页→转圈。
        // 对齐 MangaBZ「headers 要透传到图片项」的经验，把 cfHeaders 附到每张图。
        var imgHeaders = cfHeaders();
        var failStage = '';
        function extract(doc) {
            var list = [];
            try {
                // 第一层：var chapterImages = [...]
                var m = /var chapterImages\s*=\s*(\[[\s\S]*?]);/.exec(doc);
                if (m) {
                    var array = JSON.parse(m[1]);
                    for (var i = 0; i < array.length; i++) {
                        var u = full(array[i]);
                        if (u) list.push({ url: u, lazy: false, headers: imgHeaders });
                    }
                }
                // 第二层：章节正文 img[src]，排除装饰图
                if (!list.length) {
                    var imgs = DOM(doc).select('div#_imageList > img, div.chapter-content img, .chapter-img-box img, #cp_img img, img.chapter-img');
                    for (var j = 0; j < imgs.length; j++) {
                        var src = imgs[j].attr('data-src') || imgs[j].attr('data-original') || imgs[j].src() || '';
                        if (!src || /cover|avatar|logo|icon|banner|pageTip|default/i.test(src)) continue;
                        var fu = full(src);
                        if (fu) list.push({ url: fu, lazy: false, headers: imgHeaders });
                    }
                }
                // 第三层：全页 img 兜底（DOM 选择器）。
                if (!list.length) {
                    var all = DOM(doc).select('img');
                    for (var k = 0; k < all.length; k++) {
                        var s = all[k].attr('data-src') || all[k].attr('data-original') || all[k].src() || '';
                        if (!s || /cover|avatar|logo|icon|banner|pageTip|default/i.test(s)) continue;
                        var f = full(s);
                        if (f && isSiteImage(f)) list.push({ url: f, lazy: false, headers: imgHeaders });
                    }
                }
                // 第四层：对齐 Venera 现行兜底——正则抓所有 img 的 src，不依赖容器名、不限域名。
                // 站点改版换了图片容器名或图走图床域名时，前三层会全空，这层接住，避免宿主弹「解析错误」。
                if (!list.length) {
                    var srcRe = /<img[^>]+(?:src|data-src|data-original)="([^"]+)"[^>]*>/gi;
                    var sm;
                    while ((sm = srcRe.exec(doc)) !== null) {
                        var raw = sm[1];
                        if (!raw || /cover|avatar|logo|icon|banner|pageTip|default|placeholder/i.test(raw)) continue;
                        var uf = full(raw);
                        // 只收本站/图床域名，避免把广告外链当正文图
                        if (uf && isSiteImage(uf) && list.indexOf(uf) < 0) list.push({ url: uf, lazy: false, headers: imgHeaders });
                    }
                }
            } catch (e) { failStage = 'extract-exception'; /* 坏响应，交给外层重试 */ }
            return list;
        }
        var list = extract(html);
        // 仅当 html 明显是坏响应时才重试（CF 挑战页/错误页/半截响应），
        // 避免正常章节页解包出 0 图时也重试、白白多一次网络往返导致加载慢。
        // 正常章节页有 chapterImages 或正文 img 结构，即使解出 0 图也不重试。
        var s = String(html || '');
        // 只在「明确是 CF 挑战/错误页」时才同步重试（同步 fetch 会阻塞、是「卡很久」的元凶）。
        // 去掉原来 s.length<500 和「无 chapterImages 且无 img」两条过宽条件——正常短章节也会误触发重试导致卡。
        var looksBad = CF_BLOCK_RE.test(s.slice(0, 3000));
        var savedUrl = lastImagesUrl();
        if (!list.length && looksBad && savedUrl.indexOf('http') === 0) {
            failStage = '';
            try {
                // 重试也用干净头（不带过期 cookie），避免戴坏 cookie 再撞一次挑战
                var retryHeaders = { referer: mHost, 'user-agent': IMG_UA };
                var retry = fetch(savedUrl, { headers: retryHeaders });
                // 这次响应若带 CF cookie（过验证），存下来供后续章节免挑战复用
                if (retry) {
                    retry._ua = retryHeaders['user-agent'];
                    saveCfCookie(retry);
                }
                if (retry && retry.status === 200 && retry.body) {
                    list = extract(retry.body);
                }
            } catch (e) { failStage = 'retry-exception'; /* 重试失败，安全返回空列表 */ }
        }
        // 最终仍无图才记录失败信号：写 state 供排查，每会话只 log 一次不刷屏。
        if (!list.length) {
            recordFail(failStage || (looksBad ? 'bad-response' : 'no-image'), savedUrl);
        }
        return list;
    }

    getHeader() {
        // 恢复到 1.0.9 的固定头：1.1.0 曾改成 cfHeaders()，是图片阶段唯一未回退的改动。
        // 章节列表靠回退 1.0.9 基线修好，这里同样回退，避免图片下载头带失效 cookie/不匹配 UA。
        return { Referer: mHost + '/', 'user-agent': IMG_UA };
    }
})());
