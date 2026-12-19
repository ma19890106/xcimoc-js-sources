// Cosplay啦 / 次元岛（ciyuandao.com）——2026-12 实测。
//
// 关键实测结论（参考 Venera 源 ciyuandao.js，按当前页面重写）：
//  1. 站点标题已改名「次元岛」，但域名仍是 ciyuandao.com，页面结构未变。
//  2. 这是**图集站**不是漫画站：一个图集 = 一个章节 = 一张页面里的 N 张图。
//  3. 列表路由 /photo/list/{分类}-{排序}-{页码}：
//     分类 0=不限 1=正片 2=私影 3=预告；排序 0=最新 1=精选 2=周榜 3=月榜 4=获赞数。
//     两个维度可叠加（实测 1-2=正片+周榜 有数据），都做成下拉。
//  4. 搜索就是列表的 key 参数：/photo/list?key={词}（第1页）/photo/list/0-0-{page}?key={词}（后续页）。
//  5. 图片在详情页 .talk_pic img 的 src（站点现在是 src，参考源的 data-src 已无）；
//     图床 img.ciyuandao.com 是阿里云 OSS，不校验 Referer，实测带/不带都 200。
//  6. 图片 URL 带 ?x-oss-process=... 缩略参数；实测可正常访问。
var baseUrl = 'http://ciyuandao.com';
var mobileUA = 'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

function getHeaders(referer) {
    return {
        'User-Agent': mobileUA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        Referer: referer || baseUrl + '/photo'
    };
}

function imageHeaders() {
    return {
        'User-Agent': mobileUA,
        Referer: baseUrl + '/photo',
        'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
    };
}

// OSS 图床统一升级 https（站点自身是 http）
function fixImg(u) {
    var s = String(u || '').trim();
    if (!s) return null;
    if (s.indexOf('//') === 0) return 'https:' + s;
    if (s.indexOf('http://') === 0 && s.indexOf('img.ciyuandao.com') >= 0) return 'https://' + s.slice(7);
    return s;
}

// 从 /photo/show/123 → 123
function cidFromHref(href) {
    var m = /\/photo\/show\/(\d+)/.exec(String(href || ''));
    return m ? m[1] : '';
}

// 列表页 .pagen 里的最大数字就是总页数；没有则返回 fallback
function maxPage(body, fallback) {
    var nodes = body.select('.pagen a');
    var max = 0;
    for (var i = 0; i < nodes.length; i++) {
        var t = (nodes[i].text() || '').trim();
        if (!/^\d+$/.test(t)) continue;
        var n = parseInt(t, 10);
        if (n > max) max = n;
    }
    return max > 0 ? max : fallback;
}

var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 126,
            title: 'Cosplay啦',
            baseUrl: baseUrl,
            hosts: ['ciyuandao.com', 'img.ciyuandao.com'],
            cidRegex: '/photo/show/(\\d+)'
        });
    }

    getUrl(cid) {
        return baseUrl + '/photo/show/' + cid;
    }

    /* ---------------- 列表（搜索/分类共用解析） ---------------- */

    parseList(html, page) {
        var body = DOM(html);
        var list = [];
        var nodes = body.select('.pics li');
        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            var titleNode = node.select('.tits');
            if (!titleNode.length) titleNode = node.select('a');
            if (!titleNode.length) continue;
            var href = titleNode[0].href();
            var title = titleNode[0].text();
            if (!href || href.indexOf('/photo/show/') !== 0 || !title) continue;
            var cid = cidFromHref(href);
            if (!cid) continue;
            var img = node.select('img');
            var coser = node.select('.blue.line');
            var tip = node.select('.greyc');
            list.push({
                cid: cid,
                title: title,
                cover: img.length ? fixImg(img[0].src()) : null,
                update: tip.length ? tip[0].text() : null,
                author: coser.length ? coser[0].text() : null
            });
        }
        return list;
    }

    getSearchRequest(keyword, page) {
        var p = parseInt(page, 10);
        if (!(p >= 1)) p = 1;
        var kw = encodeURIComponent(keyword);
        var url = p === 1
            ? baseUrl + '/photo/list?key=' + kw
            : baseUrl + '/photo/list/0-0-' + p + '?key=' + kw;
        return { url: url, headers: getHeaders() };
    }

    parseSearch(html, page) {
        return this.parseList(html, page);
    }

    getCategories() {
        // 原版两个维度：分类（正片/私影/预告）+ 排序（最新/精选/周榜/月榜/获赞数），
        // 都做成下拉且可叠加。value 自带位置前缀，空值为「全部」字符串。
        return {
            composite: true,
            pageSize: 20,
            format: baseUrl + '/photo/list/{subject}-{order}-{page}',
            subject: [
                { title: '不限', value: '0' },
                { title: '正片', value: '1' },
                { title: '私影', value: '2' },
                { title: '预告', value: '3' }
            ],
            order: [
                { title: '最新', value: '0' },
                { title: '精选', value: '1' },
                { title: '周榜', value: '2' },
                { title: '月榜', value: '3' },
                { title: '获赞数', value: '4' }
            ]
        };
    }

    getCategoryRequest(format, page) {
        // 宿主渲染后如 /photo/list/1-2-3；空值段用「全部」维度时值为空串，
        // 这里重建一次保证两个维度都有合法数字。
        var f = String(format || '');
        var m = /\/photo\/list\/(?:(\d*)-(\d*))?(?:-?(\d+))?/.exec(f);
        var subject = m && m[1] ? m[1] : '0';
        var order = m && m[2] ? m[2] : '0';
        var pm = /-(\d+)(?:$|\?)/.exec(f);
        var p = parseInt(page, 10);
        if (!(p >= 1)) p = 1;
        return {
            url: baseUrl + '/photo/list/' + subject + '-' + order + '-' + p,
            headers: getHeaders()
        };
    }

    parseCategory(html, page) {
        return this.parseList(html, page);
    }

    /* ---------------- 详情（图集=单章节） ---------------- */

    getInfoRequest(cid) {
        return { url: this.getUrl(cid), headers: getHeaders() };
    }

    parseInfo(html, cid) {
        var body = DOM(html);
        var title = body.text('h1');
        if (!title) return null;

        var intro = body.text('.article') || null;

        // 分类 / 日期：[正片] 共4P 发布日期：2026-08-05
        var status = '';
        var update = null;
        var meta = body.text('.font14.greyc span.fleft');
        if (meta) {
            var cm = /\[([^\]]+)\]/.exec(meta);
            if (cm) status = cm[1];
            var dm = /发布日期[：:]\s*(\d{4}-\d{2}-\d{2})/.exec(meta);
            if (dm) update = dm[1];
        }

        // 标签：页面里「角色：xxx」「CN：xxx」这类「标签：链接」结构
        var tags = [];
        if (status) tags.push(status);
        var ps = body.select('.padding10 p.font14.greyc');
        for (var i = 0; i < ps.length; i++) {
            var t = (ps[i].text() || '').trim();
            if (t && tags.indexOf(t) < 0 && t.length <= 20) tags.push(t);
        }

        var images = this.pickImages(html);
        return {
            title: title,
            cover: images.length ? images[0] : null,
            author: null,
            intro: intro,
            status: status || null,
            update: update,
            finish: true,
            tags: tags
        };
    }

    pickImages(html) {
        var body = DOM(html);
        var nodes = body.select('.talk_pic img');
        var out = [];
        for (var i = 0; i < nodes.length; i++) {
            var u = fixImg(nodes[i].src() || nodes[i].attr('data-src'));
            if (u && u.indexOf('http') === 0 && out.indexOf(u) < 0) out.push(u);
        }
        return out;
    }

    /* ---------------- 章节（整本作为 1 章） ---------------- */

    getChapterRequest(html, cid) {
        return { url: this.getUrl(cid), headers: getHeaders() };
    }

    parseChapter(html, comicJson) {
        var images = this.pickImages(html);
        if (!images.length) return [];
        return [{ title: '全图（' + images.length + 'P）', path: 'all' }];
    }

    /* ---------------- 图片 ---------------- */

    getImagesRequest(cid, path) {
        return { url: this.getUrl(cid), headers: getHeaders() };
    }

    parseImages(html, chapterJson) {
        var urls = this.pickImages(html);
        var list = [];
        for (var i = 0; i < urls.length; i++) {
            list.push({ url: urls[i], lazy: false, headers: imageHeaders() });
        }
        if (!list.length) log('[images] Cosplay啦: 未解出图片 cid=' + ((chapterJson && chapterJson.cid) || ''));
        return list;
    }

    /* ---------------- 其它 ---------------- */

    getHeader() {
        return getHeaders();
    }

    getCheckRequest(cid) {
        return { url: this.getUrl(cid), headers: getHeaders() };
    }

    parseCheck(html) {
        var m = /发布日期[：:]\s*(\d{4}-\d{2}-\d{2})/.exec(String(html || ''));
        return m ? m[1] : null;
    }
})());
