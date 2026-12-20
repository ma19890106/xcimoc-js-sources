const mHost = 'https://m.ykmh.net/';
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
// 对齐 Venera ykmh.js：章节页/图片阶段用 iPhone Safari UA（该 UA 下站点图片链路更稳）
const IMG_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1';
// 详情/搜索阶段：完全对齐 Venera 已验证能拿到真实页面的那套头（Chrome/120 移动 UA + 完整浏览器头，不带 CF cookie）。
// Venera 详情请求从不带 cookie，1.1.0 给详情带 cookie 反而可能让 CF 快速拒绝 → 改回这套。
const PAGE_UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
function pageHeaders() {
    return {
        'user-agent': PAGE_UA,
        'referer': mHost,
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        'accept-language': 'zh-CN,zh;q=0.9',
        'connection': 'keep-alive'
    };
}

// 章节页 URL 缓存：getImagesRequest 时记下，parseImages 解包失败时用同步 fetch 重取一次。
// 对齐 YY 1.0.13 的自恢复机制，消除偶发坏响应导致的「解析错误」提示。
var lastImagesUrl = '';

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
}

// 第三层兜底只收本站图片：排除广告/推荐位外链，避免把无关图当正文图交出去。
function isSiteImage(u) {
    var host = String(u || '').replace(/^https?:\/\//i, '').split('/')[0].split(':')[0].toLowerCase();
    return host === 'ykmh.net' || /\.ykmh\.net$/.test(host);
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
            // 对齐 Venera 已验证的那套头，不带 CF cookie（见 pageHeaders 注释）
            headers: pageHeaders()
        };
    }

    parseSearch(html, page) {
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
            // 对齐 Venera 已验证的那套头，不带 CF cookie（见 pageHeaders 注释）
            headers: pageHeaders()
        };
    }

    parseInfo(html, cid) {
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
        // 第一层：对齐 Venera 现行结构——站点章节在 ul#chapter-list-N 里，
        // 分组名在 span.Title。旧选择器 div.chapter-body / ul.Drama 已对不上站点，
        // 是「点进漫画/章节列表弹解析错误」的真正原因。
        try {
            // 不强制外层 div.comic-chapters：站点分组容器层数会变，只认「span.Title + ul#chapter-list-N」组合更稳
            var groupRe = /<span class="Title">([^<]+)<\/span>[\s\S]*?<ul id="chapter-list-(\d+)"[^>]*>([\s\S]*?)<\/ul>/g;
            var gm;
            while ((gm = groupRe.exec(s)) !== null) {
                var g = String(gm[1]).trim();
                var itemRe = /<li>\s*<a href="([^"]+)"[^>]*>\s*<span>([^<]+)<\/span>\s*<\/a>\s*<\/li>/g;
                var im;
                while ((im = itemRe.exec(gm[3])) !== null) {
                    add(im[1], im[2], g === '连载列表' ? '' : g);
                }
            }
        } catch (e) { /* 结构不匹配，走下一层 */ }
        // 第二层：不分分组的扁平结构兜底（站点偶尔去掉分组容器）
        if (!list.length) {
            try {
                var flatRe = /<li>\s*<a href="([^"]+)"[^>]*>\s*<span>([^<]+)<\/span>\s*<\/a>\s*<\/li>/g;
                var fm;
                while ((fm = flatRe.exec(s)) !== null) add(fm[1], fm[2], '');
            } catch (e) { /* 走下一层 */ }
        }
        // 第三层：保留旧 DOM 选择器兜底，兼容尚未改版的页面
        if (!list.length) {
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
            } catch (e) { /* 安全返回已解析列表 */ }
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
        lastImagesUrl = mHost + path;
        // 带上已保存的 CF cookie + 配套 UA（有则免挑战，无则等同原来）
        return { url: lastImagesUrl, headers: cfHeaders() };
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
                // 第三层：全页 img 兜底。这是最容易误抓广告/推荐位图的一层，
                // 加两道校验：① 只收本站 ykmh.net 域名；② 至少 2 张才认（1 张基本是装饰/误抓）。
                if (!list.length) {
                    var all = DOM(doc).select('img');
                    for (var k = 0; k < all.length; k++) {
                        var s = all[k].attr('data-src') || all[k].src() || '';
                        if (!s || /cover|avatar|logo|icon|banner|pageTip|default/i.test(s)) continue;
                        var f = full(s);
                        if (f && isSiteImage(f)) list.push({ url: f, lazy: false, headers: imgHeaders });
                    }
                    if (list.length === 1) {
                        failStage = 'fallback-single';
                        list = [];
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
        var looksBad = s.length < 500
            || /Just a moment|Attention Required|cf-browser-verification|challenges\.cloudflare|Connect Error|访问验证|安全验证/i.test(s.slice(0, 3000))
            || (s.indexOf('chapterImages') < 0 && s.indexOf('<img') < 0);
        if (!list.length && looksBad && lastImagesUrl && lastImagesUrl.indexOf('http') === 0) {
            failStage = '';
            try {
                var retryHeaders = cfHeaders();
                var retry = fetch(lastImagesUrl, { headers: retryHeaders });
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
            recordFail(failStage || (looksBad ? 'bad-response' : 'no-image'), lastImagesUrl);
        }
        return list;
    }

    getHeader() {
        // 图片下载器兜底头：同样带 CF cookie + 配套 UA，保持与图片项 headers 一致。
        return cfHeaders();
    }
})());
