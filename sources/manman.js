// 漫漫漫画（m.manmanapp.com）——2026-12 实测。
//
// 关键实测结论（参考 Venera 源 manman.js，按当前页面重写）：
//  1. 桌面站 www.manmanapp.com 只做跳转，内容在移动站 m.manmanapp.com。
//  2. 搜索/分类**第1页**是服务端渲染 HTML（.classification_list li），
//     **第2页起**要 POST /search/search-ajax.html 或 /category/list-ajax.html 拿 JSON。
//  3. 详情 /comic-<cid>.html 服务端渲染；**章节目录不在 HTML 里**，
//     要靠 POST /works/comic-list-ajax.html?id=&sort=1&page=N 分页抓（每页5条），循环到不足5条为止。
//  4. 阅读页 /comic/detail-<章节id>.html，正文图在 ul.cartoon li img 的 data-original/src。
//     注意页面还有作者头像/封面等 img，必须限定 ul.cartoon 容器内。
//  5. 图片 CDN images.manmanapp.com 实测不校验 Referer，首图 200 有内容。
var baseUrl = 'https://m.manmanapp.com';
var mobileUA = 'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

function htmlHeaders(referer) {
    return {
        'User-Agent': mobileUA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        Referer: referer || baseUrl + '/'
    };
}

function ajaxHeaders(referer) {
    return {
        'User-Agent': mobileUA,
        'Accept': 'application/json, text/javascript, */*; q=0.01',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: referer || baseUrl + '/'
    };
}

function imageHeaders() {
    return {
        'User-Agent': mobileUA,
        Referer: baseUrl + '/',
        'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
    };
}

function fullUrl(u) {
    var s = String(u || '').trim();
    if (!s || s.indexOf('space.gif') >= 0) return null;
    if (s.indexOf('//') === 0) return 'https:' + s;
    if (s.indexOf('http') === 0) return s;
    return baseUrl + (s.charAt(0) === '/' ? s : '/' + s);
}

// 分类 id（站点 /comic/category-{id}.html 的真实 id）
var CATEGORIES = [
    ['女频', '21'], ['男频', '20'], ['奇幻', '29'], ['重生', '28'], ['逆袭', '27'],
    ['穿越', '26'], ['虐恋', '25'], ['西幻', '24'], ['后宫', '23'], ['玄幻', '22'],
    ['恋爱', '4'], ['都市', '18'], ['霸总', '9'], ['古风', '7'], ['搞笑', '6'],
    ['暖萌', '10'], ['日常', '12'], ['悬疑', '15'], ['仙侠', '16'], ['热血', '17'], ['恐怖', '19']
];

var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 128,
            title: '漫漫漫画',
            baseUrl: baseUrl,
            hosts: ['manmanapp.com', 'm.manmanapp.com', 'images.manmanapp.com'],
            cidRegex: '/comic-(\\d+)\\.html'
        });
    }

    getUrl(cid) {
        var s = String(cid || '');
        var m = /(\d+)/.exec(s);
        return baseUrl + '/comic-' + (m ? m[1] : s) + '.html';
    }

    /* ---------------- 列表解析（HTML 与 JSON 两种） ---------------- */

    parseHtmlList(html) {
        var body = DOM(html);
        var list = [];
        var nodes = body.select('.classification_list li');
        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            var a = node.select('a');
            if (!a.length) continue;
            var href = a[0].href();
            if (!href || href.indexOf('/comic-') !== 0) continue;
            var h3 = node.select('h3');
            var title = h3.length ? h3[0].text() : '';
            var img = node.select('img.pic');
            if (!img.length) img = node.select('img');
            if (!title && img.length) title = img[0].attr('alt');
            if (!title) continue;
            var author = node.select('.author');
            list.push({
                cid: href,
                title: title,
                cover: img.length ? fullUrl(img[0].attr('data-original') || img[0].src()) : null,
                update: author.length ? author[0].text() : null,
                author: null
            });
        }
        return list;
    }

    parseJsonList(html) {
        var json = null;
        try { json = JSON.parse(String(html || '')); } catch (e) { return []; }
        if (!json || String(json.code) !== '1') return [];
        var list = [];
        var items = json.data || [];
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            if (!it || it.id === undefined) continue;
            list.push({
                cid: '/comic-' + it.id + '.html',
                title: it.title || '',
                cover: fullUrl(it.cover_image_url),
                update: it.author ? it.author.nickname : null,
                author: null
            });
        }
        return list;
    }

    /* ---------------- 搜索 ---------------- */

    getSearchRequest(keyword, page) {
        var p = parseInt(page, 10);
        if (!(p >= 1)) p = 1;
        var kw = encodeURIComponent(keyword);
        if (p === 1) {
            return { url: baseUrl + '/search/search.html?keyword=' + kw, headers: htmlHeaders() };
        }
        return {
            url: baseUrl + '/search/search-ajax.html',
            method: 'POST',
            body: 'keyword=' + kw + '&page=' + p,
            headers: ajaxHeaders(baseUrl + '/search/search.html?keyword=' + kw)
        };
    }

    parseSearch(html, page) {
        var p = parseInt(page, 10);
        return p <= 1 ? this.parseHtmlList(html) : this.parseJsonList(html);
    }

    /* ---------------- 分类 ---------------- */

    getCategories() {
        var subject = [];
        for (var i = 0; i < CATEGORIES.length; i++) {
            subject.push({ title: CATEGORIES[i][0], value: CATEGORIES[i][1] });
        }
        return { composite: true, pageSize: 10, format: baseUrl + '/comic/category-{subject}.html', subject: subject };
    }

    getCategoryRequest(format, page) {
        var f = String(format || '');
        var m = /\/comic\/category-(\d+)\.html/.exec(f);
        var id = m ? m[1] : '21';
        var p = parseInt(page, 10);
        if (!(p >= 1)) p = 1;
        if (p === 1) {
            return { url: baseUrl + '/comic/category-' + id + '.html', headers: htmlHeaders() };
        }
        return {
            url: baseUrl + '/category/list-ajax.html',
            method: 'POST',
            body: 'id=' + id + '&page=' + p,
            headers: ajaxHeaders(baseUrl + '/comic/category-' + id + '.html')
        };
    }

    parseCategory(html, page) {
        var p = parseInt(page, 10);
        return p <= 1 ? this.parseHtmlList(html) : this.parseJsonList(html);
    }

    /* ---------------- 详情 ---------------- */

    getInfoRequest(cid) {
        return { url: this.getUrl(cid), headers: htmlHeaders() };
    }

    parseInfo(html, cid) {
        var body = DOM(html);
        var title = body.text('header .title');
        if (!title) {
            title = body.text('.cover .title');
            var badge = body.text('.cover .title strong');
            if (badge) title = title.replace(badge, '').trim();
        }
        if (!title) return null;

        var cover = body.attr('.cover .pic img', 'data-src') || body.src('.cover .pic img');
        var author = (body.text('.cover .author') || '').replace(/^[^:：]*[:：]/, '').trim() || null;
        var intro = (body.text('.introduce p') || '').replace(/^作品简介[：:]/, '').trim() || null;

        var tags = [];
        var typeText = (body.text('.cover .type') || '').replace(/^[^:：]*[:：]/, '').trim();
        if (typeText) {
            var parts = typeText.split(/[,，]/);
            for (var i = 0; i < parts.length; i++) {
                var t = parts[i].trim();
                if (t && tags.indexOf(t) < 0) tags.push(t);
            }
        }

        return {
            title: title,
            cover: fullUrl(cover),
            author: author,
            intro: intro,
            status: null,
            update: null,
            finish: false,
            tags: tags
        };
    }

    /* ---------------- 章节（POST 接口分页抓取） ---------------- */

    getChapterRequest(html, cid) {
        // 目录不在 HTML 里，保留请求给宿主拿一个占位页；真正数据靠 parseChapter 内部 fetch。
        return { url: this.getUrl(cid), headers: htmlHeaders() };
    }

    parseChapter(html, comicJson) {
        var cid = comicJson && comicJson.cid ? comicJson.cid : '';
        var m = /(\d+)/.exec(String(cid));
        if (!m) {
            // 宿主传来的 comicJson 可能缺 cid，从详情页内联 JS（applink / id:283）兜底。
            var hm = /content=(\d+)|id:(\d+)|comic-(\d+)\.html/.exec(String(html || ''));
            if (hm) cid = hm[1] || hm[2] || hm[3] || '';
            else return [];
        } else {
            cid = m[1];
        }
        var out = [];
        var seen = {};
        // 每页 5 条，一批抓 8 页，循环到某页不足 5 条为止。
        // 页是连续递增的：某页不足5条即为最后一页，同批后续页不用再请求。
        var start = 1;
        for (var round = 0; round < 15; round++) {
            var done = false;
            for (var i = 0; i < 8; i++) {
                var pg = start + i;
                var resp = null;
                try {
                    resp = fetch(baseUrl + '/works/comic-list-ajax.html', {
                        method: 'POST',
                        body: 'id=' + cid + '&sort=1&page=' + pg,
                        headers: ajaxHeaders(baseUrl + '/comic-' + cid + '.html')
                    });
                } catch (e) { done = true; break; }
                if (!resp || !resp.body) { done = true; break; }
                var json = null;
                try { json = JSON.parse(resp.body); } catch (e) { done = true; break; }
                if (!json || String(json.code) !== '1') { done = true; break; }
                var items = json.data || [];
                for (var k = 0; k < items.length; k++) {
                    var ch = items[k];
                    if (!ch || ch.id === undefined || seen[ch.id]) continue;
                    seen[ch.id] = 1;
                    out.push({
                        title: String(ch.title || '').replace(/\s+/g, ' ').trim(),
                        path: String(ch.id)
                    });
                }
                if (items.length < 5) { done = true; break; }
            }
            if (done) break;
            start += 8;
        }
        // 统一倒序（最新在前）：接口 sort=1 返回正序（第1话在前），抓完后翻转。
        out.reverse();
        if (!out.length) log('[chapter] 漫漫漫画: 未抓到章节，可能是 fetch 在宿主不可用或请求超时 cid=' + cid);
        return out;
    }

    /* ---------------- 图片 ---------------- */

    getImagesRequest(cid, path) {
        var m = /(\d+)/.exec(String(path || ''));
        var id = m ? m[1] : path;
        return {
            url: baseUrl + '/comic/detail-' + id + '.html',
            headers: htmlHeaders(this.getUrl(cid))
        };
    }

    parseImages(html, chapterJson) {
        var body = DOM(html);
        var nodes = body.select('ul.cartoon li img');
        var list = [];
        for (var i = 0; i < nodes.length; i++) {
            var raw = nodes[i].attr('data-original') || nodes[i].src() || '';
            // 付费章节：站点只放一张 /images/pay_end.jpg 占位图，不是真图。
            // 必须识别并丢弃，否则 App 会拿这张 1x1 占位图当图片导致「解析错误」。
            if (raw.indexOf('pay_end') >= 0) continue;
            var u = fullUrl(raw);
            if (!u || u.indexOf('http') !== 0) continue;
            list.push({ url: u, lazy: false, headers: imageHeaders() });
        }
        if (!list.length) {
            log('[images] 漫漫漫画: 该章节为付费章节（需 App 内购买），脚本无法绕过 path=' +
                ((chapterJson && chapterJson.path) || ''));
        }
        return list;
    }

    /* ---------------- 其它 ---------------- */

    getHeader() {
        return htmlHeaders();
    }

    getCheckRequest(cid) {
        return { url: this.getUrl(cid), headers: htmlHeaders() };
    }

    parseCheck(html) {
        var m = /(\d{4}-\d{2}-\d{2})/.exec(String(html || ''));
        return m ? m[1] : null;
    }
})());
