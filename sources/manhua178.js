// 178漫画网（www.patternrecognition.cn）——漫客栈(mkzhan)镜像站，2026-12 实测。
//
// 关键实测结论（参考 Venera 源 manhua178.js，选择器与判定按当前页面重写）：
//  1. 域名 patternrecognition.cn 会 301 到 www.patternrecognition.cn，直接用带 www 的。
//  2. 分类 /category/{id}/、搜索 /search/{关键词}/?page=N、详情 /book/{id}/、
//     章节 /chapter/{书id}/{章节id}.html，全部服务端渲染。
//  3. 图片在章节页 <img class="lazy" data-original="http://content.mkzcdn.com/...">，
//     URL 自带 auth_key。**老书（2022 年前抓取）auth_key 已过期，CDN 固定 403，
//     站点自身也打不开**；新书（auth_key 是 2026 年）正常。
//  4. 图片失效判定：auth_key 是章节页生成时的静态签名（10 位秒级时间戳），有有限时效；
//     实测当天生成的可用、6 天前的 403，且站点缓存章节页、刷新拿不到新 key。
//     超过 48 小时即视为失效，parseImages 返回空并在简介给出「图片已丢失，请全网搜索」。
//  5. 图片 CDN 对 Referer 不敏感（带/不带都可），实测新书 18/18 全 200。
var baseUrl = 'https://www.patternrecognition.cn';
var mobileUA = 'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
var LOST_IMG_TIP = '【图片已丢失，请全网搜索】';

// auth_key 是章节页生成时的静态签名，实测有有限时效：
// 当天生成的可用（book/5000 的 key 9 小时后仍 200），6 天前的已 403（book/2）。
// 阈值取 48 小时：超过即视为图片已失效（站点自身也打不开，刷新也拿不到新 key）。
var AUTH_KEY_MAX_AGE = 48 * 3600;

function authExpired(authKey) {
    if (!(authKey > 0)) return false;
    var nowSec = Math.floor(Date.now() / 1000);
    return (nowSec - authKey) > AUTH_KEY_MAX_AGE;
}

function getHeaders(referer) {
    return {
        'User-Agent': mobileUA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        Referer: referer || baseUrl + '/'
    };
}

// 实测：content.mkzcdn.com 带 Referer 反而 403，不带才 200（与常见防盗链相反）。
// 所以图片请求头里**不要**放 Referer。
function imageHeaders() {
    return {
        'User-Agent': mobileUA,
        'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
    };
}

function fullUrl(u) {
    var s = String(u || '').trim();
    if (!s || s.indexOf('loding') >= 0) return null;
    if (s.indexOf('//') === 0) return 'https:' + s;
    if (s.indexOf('http') === 0) return s;
    return baseUrl + (s.charAt(0) === '/' ? s : '/' + s);
}

// 分类题材（站点 /category/<id>/ 的真实 id）
var CATEGORIES = [
    ['全部', ''], ['霸总', '1'], ['恋爱', '2'], ['生活', '3'], ['热血', '4'],
    ['后宫', '5'], ['玄幻', '6'], ['修真', '7'], ['古风', '8'], ['校园', '9'],
    ['动作', '10'], ['竞技', '11'], ['搞笑', '12'], ['战争', '13'], ['穿越', '14'],
    ['冒险', '15'], ['灵异', '16'], ['架空', '17'], ['悬疑', '18'], ['恐怖', '19'],
    ['励志', '20'], ['科幻', '21'], ['同人', '22'], ['其他', '23'], ['真人', '24']
];

// 从章节页提取图片 URL 与 auth_key 时间
function extractImages(html) {
    var s = String(html || '');
    var urls = [];
    var re = /<img[^>]*class="[^"]*lazy[^"]*"[^>]*data-original="([^"]+)"/g;
    var m;
    while ((m = re.exec(s)) !== null) {
        var u = fullUrl(m[1]);
        if (u && u.indexOf('mkzcdn') >= 0) urls.push(u);
    }
    if (!urls.length) {
        // 兜底：直接抓 content.mkzcdn.com 的 http(s) URL
        var re2 = /(https?:\/\/content\.mkzcdn\.com\/[^"'\s<]+)/g;
        while ((m = re2.exec(s)) !== null) urls.push(m[1]);
    }
    var ak = /auth_key=(\d+)/.exec(s);
    return { urls: urls, authKey: ak ? parseInt(ak[1], 10) : 0 };
}

var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 125,
            title: '178漫画网',
            baseUrl: baseUrl,
            hosts: ['patternrecognition.cn', 'mkzcdn.com'],
            cidRegex: '/book/(\\d+)/'
        });
    }

    getUrl(cid) {
        var s = String(cid || '');
        if (s.indexOf('http') === 0) return s;
        if (s.indexOf('/book/') !== 0) s = '/book/' + s + '/';
        return baseUrl + s;
    }

    /* ---------------- 列表（分类/搜索共用解析） ---------------- */

    parseList(html) {
        var body = DOM(html);
        var list = [];
        var nodes = body.select('li');
        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            var titleNode = node.select('.manga-list-2-title');
            if (!titleNode.length) titleNode = node.select('.book-list-info-title');
            if (!titleNode.length) continue;
            var link = titleNode[0].select('a');
            if (!link.length) link = node.select('.book-list-cover a');
            if (!link.length) continue;
            var href = link[0].href();
            if (!href || href.indexOf('/book/') !== 0) continue;
            var title = titleNode[0].text();
            if (!title) continue;
            var coverNode = node.select('.manga-list-2-cover-img');
            if (!coverNode.length) coverNode = node.select('.book-list-cover-img');
            var cover = coverNode.length ? (coverNode[0].attr('data-original') || coverNode[0].src()) : null;
            var tipNode = node.select('.manga-list-2-tip');
            if (!tipNode.length) tipNode = node.select('.book-list-info-desc');
            list.push({
                cid: href,
                title: title,
                cover: fullUrl(cover),
                update: tipNode.length ? tipNode[0].text() : null,
                author: null
            });
        }
        return list;
    }

    getSearchRequest(keyword, page) {
        var p = parseInt(page, 10);
        if (!(p >= 1)) p = 1;
        return {
            url: baseUrl + '/search/' + encodeURIComponent(keyword) + '/?page=' + p,
            headers: getHeaders()
        };
    }

    parseSearch(html, page) {
        return this.parseList(html);
    }

    getCategories() {
        var subject = [];
        for (var i = 0; i < CATEGORIES.length; i++) {
            subject.push({ title: CATEGORIES[i][0], value: CATEGORIES[i][1] });
        }
        return {
            composite: true,
            pageSize: 50,
            // 组合顺序固定：/category/{题材}/end/{状态}/?page=N
            // 题材在前、状态在后；状态在前（/category/end/1/2/）题材会被忽略。
            // value 自带段名前缀，「全部」为空串，空段由 getCategoryRequest 省略。
            format: baseUrl + '/category/{subject}{progress}/',
            subject: subject,
            progress: [
                { title: '全部', value: '' },
                { title: '连载中', value: 'end/0/' },
                { title: '已完结', value: 'end/1/' }
            ]
        };
    }

    getCategoryRequest(format, page) {
        var f = String(format || '');
        var sm = /\/category\/(\d*)/.exec(f);
        var subject = sm ? sm[1] : '';
        var pm = /end\/([01])/.exec(f);
        var progress = pm ? 'end/' + pm[1] + '/' : '';
        var url = baseUrl + '/category/';
        if (subject) url += subject + '/';
        if (progress) url += progress;
        var p = parseInt(page, 10);
        if (p > 1) url += '?page=' + p;
        return { url: url, headers: getHeaders() };
    }

    parseCategory(html, page) {
        return this.parseList(html);
    }

    /* ---------------- 详情 ---------------- */

    getInfoRequest(cid) {
        return { url: this.getUrl(cid), headers: getHeaders() };
    }

    parseInfo(html, cid) {
        var body = DOM(html);
        var title = body.text('.detail-main-info-title');
        if (!title) return null;

        var cover = body.attr('.detail-main-cover img', 'data-original') ||
            body.src('.detail-main-cover img');
        var author = (body.text('.detail-main-info-author') || '').replace(/^作者[:：]\s*/, '');
        var intro = body.text('.detail-main-info-description') || null;
        var status = body.text('.detail-list-title-1') || null;
        var update = (body.text('.detail-list-title-3') || '').replace(/更新$/, '') || null;

        var tags = [];
        var tagNodes = body.select('.detail-main-info-class a');
        for (var i = 0; i < tagNodes.length; i++) {
            var t = (tagNodes[i].text() || '').trim();
            if (t && tags.indexOf(t) < 0) tags.push(t);
        }

        // 老书判定：详情页不含图片 URL，抓第一章看 auth_key。
        // 2024 年前的 auth_key 已过期、CDN 固定 403（站点自身也打不开），
        // 在简介前加提示。fetch 在个别 APK 里可能返回 null，失败则不加提示，不影响主流程。
        var introOut = intro;
        var firstChapter = body.select('#detail-list-select li a');
        if (firstChapter.length) {
            var firstHref = firstChapter[0].href() || '';
            if (firstHref.indexOf('/chapter/') === 0) {
                try {
                    var probe = fetch(baseUrl + firstHref, { headers: getHeaders(this.getUrl(cid)) });
                    if (probe && probe.body) {
                        var ak = /auth_key=(\d+)/.exec(probe.body);
                        if (ak && authExpired(parseInt(ak[1], 10))) {
                            introOut = LOST_IMG_TIP + (intro ? '\n' + intro : '');
                        }
                    }
                } catch (e) { /* fetch 不可用时忽略 */ }
            }
        }

        return {
            title: title,
            cover: fullUrl(cover),
            author: author || null,
            intro: introOut,
            status: status,
            update: update,
            finish: status && status.indexOf('完结') >= 0,
            tags: tags
        };
    }

    /* ---------------- 章节 ---------------- */

    getChapterRequest(html, cid) {
        return { url: this.getUrl(cid), headers: getHeaders() };
    }

    parseChapter(html, comicJson) {
        var body = DOM(html);
        var lis = body.select('#detail-list-select li');
        var out = [];
        for (var i = 0; i < lis.length; i++) {
            var a = lis[i].select('a');
            if (!a.length) continue;
            var href = a[0].href();
            var title = a[0].text();
            if (!href || href.indexOf('/chapter/') !== 0 || !title) continue;
            out.push({ title: title, path: href.replace(/^\/+/, '').replace(/\/+$/, '') });
        }
        // 统一倒序（最新在前）：站点 DOM 是「新话在前」，直接保持原顺序即可。
        return out;
    }

    /* ---------------- 图片 ---------------- */

    getImagesRequest(cid, path) {
        var url = baseUrl + '/' + String(path || '').replace(/^\/+/, '');
        // 不带 Referer：宿主会用此头验证图片，而 CDN 带 Referer 会 403。
        return { url: url, headers: imageHeaders() };
    }

    parseImages(html, chapterJson) {
        var r = extractImages(html);
        if (!r.urls.length) {
            log('[images] 178漫画网: 未解出图片 path=' + ((chapterJson && chapterJson.path) || ''));
            return [];
        }
        // auth_key 过期（超过 48 小时）：图片 CDN 固定 403，站点自身也打不开，刷新无效。
        if (authExpired(r.authKey)) {
            log('[images] 178漫画网: 图片 auth_key 已过期，' + LOST_IMG_TIP +
                ' path=' + ((chapterJson && chapterJson.path) || ''));
            return [];
        }
        var list = [];
        for (var i = 0; i < r.urls.length; i++) {
            list.push({ url: r.urls[i], lazy: false, headers: imageHeaders() });
        }
        return list;
    }

    /* ---------------- 其它 ---------------- */

    getHeader() {
        // 故意不带 Referer：图片 CDN 带 Referer 会 403，而图片阶段宿主会用
        // getHeader() 兜底。各页面请求头（getHeaders）已自带 Referer，不受影响。
        return { 'User-Agent': mobileUA, 'Accept-Language': 'zh-CN,zh;q=0.9' };
    }

    getCheckRequest(cid) {
        return { url: this.getUrl(cid), headers: getHeaders() };
    }

    parseCheck(html) {
        return (DOM(html).text('.detail-list-title-3') || '').replace(/更新$/, '') || null;
    }
})());
