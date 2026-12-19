// 看漫画（m.kanman.com）——与 178 漫画(www.178.com) 同系，2026-12 实测。
//
// 关键实测结论（参考 Venera 源 kanman.js，但选择器/字段按当前页面重写）：
//  1. 搜索与分类走 JSON API：/api/getsortlist/?orderby=click&search_key=&comic_sort=&size=30&page=N，
//     需带 X-Requested-With: XMLHttpRequest。返回 data.data[]，字段 comic_id/comic_name/cover_img 等。
//  2. 详情页 /<comicId>/ 服务端渲染。标题在 h1.comic-title#js_comic_id，
//     封面在 .comic-detail-cover img 的 data-src（src 是占位图，且 data-src 是 // 协议相对）。
//  3. 章节列表 #js_chapter_list li.item **全量在 HTML 里**（前端只分页显示 20 条，
//     但源码包含全部），按 data-index 升序即阅读顺序。不要按 20 条分页去请求。
//  4. 图片在章节页内联 window.comicInfo.current_chapter.chapter_img_list = [...]，
//     地址带 auth_key（约 1 小时有效），每次打开章节重新取即可。
//     CDN hw-chapter*.kaimanhua.com 需 Referer: m.kanman.com。
//  5. API 的 search_key 对部分版权漫画（如斗破苍穹）返回 0 条，属站点资源缺失，非脚本问题。
var baseUrl = 'https://m.kanman.com';
var mobileUA = 'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

function htmlHeaders() {
    return {
        'User-Agent': mobileUA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        Referer: baseUrl + '/'
    };
}

function apiHeaders() {
    return {
        'User-Agent': mobileUA,
        'Accept': 'application/json, text/javascript, */*; q=0.01',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: baseUrl + '/'
    };
}

function imageHeaders() {
    return {
        'User-Agent': mobileUA,
        Referer: baseUrl + '/',
        'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
    };
}

// //image.yqmh.com/... → https://image.yqmh.com/...
function fullUrl(u) {
    var s = String(u || '').trim();
    if (!s) return null;
    if (s.indexOf('//') === 0) return 'https:' + s;
    if (s.indexOf('http') === 0) return s;
    return baseUrl + (s.charAt(0) === '/' ? s : '/' + s);
}

function pad2(n) {
    n = parseInt(n, 10);
    return n < 10 ? '0' + n : '' + n;
}

// 毫秒时间戳 → yyyy-MM-dd
function formatTime(ms) {
    var t = parseInt(ms, 10);
    if (!(t > 0)) return null;
    var d = new Date(t);
    if (isNaN(d.getTime())) return null;
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

// comic_type: "maoxian,冒险|shenmo,神魔|..." → 中文题材数组
function parseTags(comicType) {
    var tags = [];
    var parts = String(comicType || '').split('|');
    for (var i = 0; i < parts.length; i++) {
        var seg = parts[i].split(',');
        var name = (seg[1] || seg[0] || '').trim();
        if (name && tags.indexOf(name) < 0) tags.push(name);
    }
    return tags;
}

// 分类题材（m.kanman.com/sort/*.html 的 comic_sort 值，只取移动端有数据的）
var CATEGORIES = [
    ['全部', ''], ['热血', 'rexue'], ['玄幻', 'xuanhuan'], ['恋爱', 'lianai'],
    ['古风', 'gufeng'], ['搞笑', 'gaoxiao'], ['穿越', 'chuanyue'], ['修真', 'xiuzhen'],
    ['都市', 'dushi'], ['冒险', 'maoxian'], ['生活', 'shenghuo'], ['漫改', 'mangai'],
    ['霸总', 'bazong'], ['神魔', 'shenmo'], ['武侠', 'wuxia'], ['科幻', 'kehuan'],
    ['游戏', 'youxi'], ['动作', 'dongzuo'], ['悬疑', 'xuanyi'], ['战争', 'zhanzhen'],
    ['历史', 'lishi'], ['萝莉', 'luoli'], ['社会', 'shehui'], ['连载', 'lianzai'],
    ['完结', 'wanjie'], ['精品', 'jingpin']
];

// 从章节页内联 JSON 里解出 chapter_img_list
function extractImages(html) {
    var m = /chapter_img_list\s*:\s*\[([\s\S]*?)\]/.exec(String(html || ''));
    if (!m) return [];
    var urls = [];
    var re = /"([^"]+)"/g, mm;
    while ((mm = re.exec(m[1])) !== null) {
        var u = mm[1].replace(/\\\//g, '/').trim();
        if (u.indexOf('http') === 0) urls.push(u);
    }
    return urls;
}

var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 124,
            title: '看漫画',
            baseUrl: baseUrl,
            hosts: ['kanman.com', 'm.kanman.com', 'kaimanhua.com', 'yqmh.com'],
            cidRegex: '(\\d+)'
        });
    }

    getUrl(cid) {
        return baseUrl + '/' + cid + '/';
    }

    /* ---------------- 列表（搜索/分类共用 API） ---------------- */

    parseApiList(html) {
        var json = null;
        try { json = JSON.parse(String(html || '')); } catch (e) { return []; }
        var items = (json && json.data && json.data.data) || [];
        var list = [];
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            var cid = String(it.comic_id || '');
            if (!cid) continue;
            var title = it.comic_name || '';
            if (!title) continue;
            var last = it.last_chapter_name || '';
            list.push({
                cid: cid,
                title: title,
                cover: fullUrl(it.cover_img) || ('https://image.yqmh.com/mh/' + cid + '.jpg-300x400.jpg'),
                update: last ? ('更新至 ' + last) : formatTime(it.update_time),
                author: it.comic_author || null,
                intro: it.cartoon_desc || null,
                tags: parseTags(it.comic_type)
            });
        }
        return list;
    }

    getSearchRequest(keyword, page) {
        var p = parseInt(page, 10);
        if (!(p >= 1)) p = 1;
        return {
            url: baseUrl + '/api/getsortlist/?orderby=click&search_key=' + encodeURIComponent(keyword) +
                '&size=30&page=' + p,
            headers: apiHeaders()
        };
    }

    parseSearch(html, page) {
        return this.parseApiList(html);
    }

    getCategories() {
        var subject = [];
        for (var i = 0; i < CATEGORIES.length; i++) {
            subject.push({ title: CATEGORIES[i][0], value: CATEGORIES[i][1] });
        }
        return {
            composite: true,
            pageSize: 30,
            // 站点有题材(comic_sort)与排序(orderby)两个维度；地区类虽在网页上有链接，
            // 但 API 实测全部返回 0 条，故不做地区维度。
            format: baseUrl + '/api/getsortlist/?orderby={order}&search_key=&comic_sort={subject}&size=30&page={page}',
            subject: subject,
            order: [
                { title: '人气', value: 'click' },
                { title: '更新', value: 'date' },
                { title: '收藏', value: 'shoucang' },
                { title: '评分', value: 'score' }
            ]
        };
    }

    // 分类 format 是 query string，宿主直接渲染即可；这里重建一次，防止空值
    // 拼成 orderby=&comic_sort=& 这类非法参数。
    getCategoryRequest(format, page) {
        var f = String(format || '');
        var sm = /comic_sort=([^&]*)/.exec(f);
        var sort = sm ? sm[1] : '';
        var om = /orderby=([^&]*)/.exec(f);
        var order = om && om[1] ? om[1] : 'click';
        var pm = /page=(\d+)/.exec(f);
        var p = pm ? parseInt(pm[1], 10) : parseInt(page, 10);
        if (!(p >= 1)) p = 1;
        return {
            url: baseUrl + '/api/getsortlist/?orderby=' + encodeURIComponent(order) +
                '&search_key=&comic_sort=' + encodeURIComponent(sort) +
                '&size=30&page=' + p,
            headers: apiHeaders()
        };
    }

    parseCategory(html, page) {
        return this.parseApiList(html);
    }

    /* ---------------- 详情 ---------------- */

    getInfoRequest(cid) {
        return { url: this.getUrl(cid), headers: htmlHeaders() };
    }

    parseInfo(html, cid) {
        var body = DOM(html);
        var title = body.text('h1.comic-title');
        if (!title) title = body.text('#js_comic_id');
        if (!title) return null;

        var cover = body.attr('.comic-detail-cover img', 'data-src') ||
            body.src('.comic-detail-cover img');
        cover = fullUrl(cover);

        var intro = body.text('#js_desc_content') || null;

        var tags = [];
        var tagNodes = body.select('.comic-tags li.item a');
        for (var i = 0; i < tagNodes.length; i++) {
            var t = (tagNodes[i].text() || '').trim();
            if (t && tags.indexOf(t) < 0) tags.push(t);
        }

        var author = body.text('ul.comic-figure .figcaption-title a') || null;

        var status = '';
        var update = null;
        var st = (body.text('.comic-update-status') || '').trim();
        if (st) {
            var m = /^(\S+?)\s+最后更新于\s*(\d{4}-\d{2}-\d{2})/.exec(st);
            if (m) {
                status = m[1];
                update = m[2];
            } else {
                status = st;
            }
        }

        return {
            title: title,
            cover: cover,
            author: author,
            intro: intro,
            status: status || null,
            update: update,
            finish: status.indexOf('完结') >= 0,
            tags: tags
        };
    }

    /* ---------------- 章节 ---------------- */

    getChapterRequest(html, cid) {
        return { url: this.getUrl(cid), headers: htmlHeaders() };
    }

    parseChapter(html, comicJson) {
        var body = DOM(html);
        var lis = body.select('#js_chapter_list li.item');
        var out = [];
        for (var i = 0; i < lis.length; i++) {
            var li = lis[i];
            var a = li.select('a.chapter-name');
            if (!a.length) a = li.select('a');
            if (!a.length) continue;
            var href = a[0].href();
            if (!href) continue;
            if (href.indexOf('http') !== 0) href = baseUrl + (href.charAt(0) === '/' ? href : '/' + href);
            var title = a[0].attr('title') || a[0].text() || '';
            title = title.replace(/\d{1,2}-\d{1,2}/g, '').trim();
            if (!title) continue;
            out.push({ title: title, path: pathFromUrl(href) });
        }
        // 统一按倒序输出（最新在前），与其它源一致。
        // 站点 DOM 是按 data-index 升序（第1话在前）渲染的，直接反转即可，
        // 这样请假条/公告等非数字章节也能保持站点给定的相对顺序。
        out.reverse();
        return out;
    }

    /* ---------------- 图片 ---------------- */

    getImagesRequest(cid, path) {
        var url = baseUrl + '/' + path;
        if (url.indexOf('http') !== 0) url = baseUrl + (url.charAt(0) === '/' ? url : '/' + url);
        return {
            url: url,
            headers: {
                'User-Agent': mobileUA,
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'zh-CN,zh;q=0.9',
                Referer: this.getUrl(cid)
            }
        };
    }

    parseImages(html, chapterJson) {
        var urls = extractImages(html);
        var list = [];
        for (var i = 0; i < urls.length; i++) {
            list.push({ url: urls[i], lazy: false, headers: imageHeaders() });
        }
        if (!list.length) {
            log('[images] 看漫画: 未解出 chapter_img_list，可能已下架或需登录付费 path=' +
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
        var st = DOM(html).text('.comic-update-status') || '';
        var m = /最后更新于\s*(\d{4}-\d{2}-\d{2})/.exec(st);
        return m ? m[1] : null;
    }
})());

// 从完整 URL 里取相对 path（去掉域名与首尾斜杠）
function pathFromUrl(href) {
    var s = String(href || '');
    s = s.replace(/^https?:\/\/[^\/]+/, '');
    s = s.replace(/^\/+/, '').replace(/\/+$/, '');
    return s;
}
