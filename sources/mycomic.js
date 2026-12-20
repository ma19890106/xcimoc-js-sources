// 站点实际入口是 /cn（Venera 官方源同样用 https://mycomic.com/cn），
// 旧版脚本用 /comics、/chapters 是错的；图片走 biccam.com 图床。
const siteBase = 'https://mycomic.com';
const baseUrl = siteBase + '/cn';
const CDN_HOST = 'biccam.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function isFinishText(text) {
    return text !== null && (text.indexOf('完结') >= 0 || text.indexOf('Completed') >= 0 || text.indexOf('完結') >= 0);
}

function unescapeJava(s) {
    return String(s)
        .replace(/\\u([0-9a-fA-F]{4})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
        .replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\t/g, '\t')
        .replace(/\\"/g, '"').replace(/\\\\/g, '\\');
}

// 从 HTML <meta> 取内容（站点标题/封面/简介/作者都在 meta 里，比 DOM 选择器稳）
function metaContent(html, name) {
    var s = String(html || '');
    var m = new RegExp('<meta[^>]*?(?:name|property)=["\']' + name + '["\'][^>]*?content=["\']([^"\']*)["\']', 'i').exec(s);
    if (m) return m[1];
    m = new RegExp('<meta[^>]*?content=["\']([^"\']*)["\'][^>]*?(?:name|property)=["\']' + name + '["\']', 'i').exec(s);
    return m ? m[1] : '';
}

function comicHeaders(referer) {
    return {
        'user-agent': UA,
        'referer': referer || (siteBase + '/'),
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'accept-language': 'zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7'
    };
}

// CF 挑战页检测（站点全站人机验证，未过时返回的是挑战页而非漫画列表）
function isCfChallenge(s) {
    return /Just a moment|cf-browser-verification|challenge-platform|__cf_chl_|Attention Required/i.test(String(s || '').slice(0, 6000));
}

function warnChallengeOnce() {
    var now = Date.now();
    var last = Number(getState('cfWarnAt') || 0);
    if (now - last < 8000) return;
    setState('cfWarnAt', now);
    showToast('MYCOMIC 需要人机验证：搜索时 App 会自动弹出验证界面，照着点完即可');
}

// 临时诊断项：搜索为空时放进结果列表，让用户直接看到状态（定位后移除）
function diagItem(reason, detail) {
    return {
        cid: 'diag',
        title: '[诊断] ' + reason + ' — ' + detail,
        cover: '',
        update: '',
        author: 'MYCOMIC 诊断（非漫画，勿点）'
    };
}

var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 103,
            title: 'MYCOMIC',
            baseUrl: siteBase,
            hosts: ['mycomic.com'],
            // 有 Cloudflare 防护：默认不启用，需 WebView 完成一次验证
            defaultEnable: false,
            webConfig: {
                // 站点全站 Cloudflare 交互验证：每个阶段都显式开启 CF 处理 + 允许弹出验证界面给用户处理。
                // 同一站点验证一次后 Cookie 会落盘复用，后续搜索/详情/图片免验证。
                search: { useWebParser: true, autoScroll: false, handleCloudflare: true, cloudflareTimeoutMs: 180000, interactiveChallenge: true },
                info: { useWebParser: true, autoScroll: false, handleCloudflare: true, cloudflareTimeoutMs: 180000, interactiveChallenge: true },
                chapter: { useWebParser: true, autoScroll: false, handleCloudflare: true, cloudflareTimeoutMs: 180000, interactiveChallenge: true },
                images: { useWebParser: true, autoScroll: false, handleCloudflare: true, cloudflareTimeoutMs: 180000, interactiveChallenge: true }
            }
        });
    }

    getSearchRequest(keyword, page) {
        var url = baseUrl + '/comics?q=' + encodeURIComponent(keyword);
        if (page && page > 1) url += '&page=' + page;
        log('[mycomic] 发起搜索 page=' + page + ' url=' + url);
        return { url: url, headers: comicHeaders() };
    }

    parseSearch(html, page) {
        var list = [];
        var s = String(html || '');
        var cf = isCfChallenge(s);
        var head = s.slice(0, 160).replace(/\s+/g, ' ');
        // 诊断 log：一次搜索打两条——收到什么 + 解出几条。不刷屏。
        log('[mycomic] 搜索收到 htmlLen=' + s.length + ' CF挑战=' + cf + ' 开头=' + head);
        if (cf) {
            warnChallengeOnce();
            log('[mycomic] 结果=CF挑战页（人机验证未过）');
            return [diagItem('验证未过', 'CF挑战页 htmlLen=' + s.length)];
        }
        var nodes = [];
        try {
            var body = DOM(html);
            nodes = body.select('a[href*="/cn/comics/"]');
        } catch (e) {
            log('[mycomic] DOM解析异常=' + e);
        }
        log('[mycomic] 卡片节点数=' + nodes.length);
        var seen = {};
        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            var href = node.href() || '';
            var m = /\/cn\/comics\/(\d+)/.exec(href);
            if (!m || seen[m[1]]) continue;
            var cid = m[1];
            var cover = node.attr('img', 'data-src') || node.src('img') || '';
            var title = node.attr('img', 'alt') || node.text() || cid;
            seen[cid] = true;
            list.push({
                cid: cid,
                title: decodeURIComponent(String(title).trim()),
                cover: cover,
                update: node.text('div.truncate') || '',
                author: ''
            });
        }
        log('[mycomic] 结果=解出' + list.length + '部');
        // 解出 0 部时，返回一条诊断项：用户能在搜索列表里直接看到状态并截图，
        // 不用去 App 里找日志入口。定位完成后移除。
        if (!list.length) {
            return [diagItem('无结果', '卡片节点=' + nodes.length + ' htmlLen=' + s.length)];
        }
        return list;
    }

    getUrl(cid) {
        return baseUrl + '/comics/' + cid;
    }

    getInfoRequest(cid) {
        return { url: this.getUrl(cid), headers: comicHeaders(siteBase + '/') };
    }

    parseInfo(html, cid) {
        var s = String(html || '');
        var title = metaContent(s, 'og:title') || cid;
        title = String(title).replace(/\s*-\s*MYCOMIC.*$/, '').trim();
        var cover = metaContent(s, 'og:image') || (siteBase + '/' + CDN_HOST + '/comics/' + cid + '.jpg');
        var intro = metaContent(s, 'description');
        var author = metaContent(s, 'author');
        var keywords = metaContent(s, 'keywords');
        var tags = [];
        var kws = String(keywords || '').split(',');
        var countryMap = { '日本': 1, '内地': 1, '韩国': 1, '欧美': 1, '港台': 1, '其他': 1 };
        var audienceMap = { '少年': 1, '少女': 1, '青年': 1, '儿童': 1, '通用': 1 };
        for (var i = 0; i < kws.length; i++) {
            var kw = kws[i].trim();
            if (!kw) continue;
            if (countryMap[kw] || audienceMap[kw] || tags.indexOf(kw) < 0) tags.push(kw);
        }
        if (author && tags.indexOf(author) < 0) tags.push(author);
        return {
            title: title,
            cover: cover,
            author: author,
            intro: intro,
            update: '',
            finish: isFinishText(s),
            tags: tags
        };
    }

    parseChapter(html, comicJson) {
        var list = [];
        var s = String(html || '');
        // 章节列表在 Alpine.js 的 x-data 属性里：chapters: [{id,title},...]
        var m = /chapters:\s*(\[[\s\S]*?\])/.exec(s);
        if (m) {
            try {
                var arr = JSON.parse(m[1]);
                for (var i = 0; i < arr.length; i++) {
                    list.push({
                        title: unescapeJava(String(arr[i].title || '')),
                        path: String(arr[i].id),
                        group: ''
                    });
                }
            } catch (e) { /* 解析失败走 DOM 兜底 */ }
        }
        if (!list.length) {
            var nodes = DOM(s).select('a[href*="/cn/chapters/"]');
            var seen = {};
            for (var j = 0; j < nodes.length; j++) {
                var cm = /\/cn\/chapters\/(\d+)/.exec(nodes[j].href() || '');
                if (!cm || seen[cm[1]]) continue;
                seen[cm[1]] = true;
                var t = (nodes[j].text() || '').trim();
                if (t) list.push({ title: t, path: cm[1], group: '' });
            }
        }
        return list;
    }

    getImagesRequest(cid, path) {
        return {
            url: baseUrl + '/chapters/' + path,
            headers: comicHeaders(siteBase + '/cn/comics/' + cid)
        };
    }

    parseImages(html) {
        var list = [];
        var body = DOM(html);
        var nodes = body.select('img.page');
        if (!nodes.length) nodes = body.select('img');
        for (var i = 0; i < nodes.length; i++) {
            var src = nodes[i].attr('data-src') || nodes[i].src() || '';
            if (!src || src.indexOf(CDN_HOST) < 0) continue;
            list.push({ url: src, lazy: false });
        }
        return list;
    }

    getHeader() {
        return comicHeaders();
    }
})());
