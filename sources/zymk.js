// 知音漫客（m.zymk.cn）——2026-12 实测。
//
// 关键实测结论（参考 Venera 源 zymk.js，字段与选择器按当前页面核实）：
//  1. 搜索/分类走 JSON API：/apinew/getsortlist_new?type=|key=&sort=&page=N&client-type=wap，
//     需 X-Requested-With: XMLHttpRequest。返回 data.page.comic_list[]。
//  2. 详情 /<comicId>/ 服务端渲染：标题 h1.name、封面 .comic-info img、标签 ul.tags-box、章节 ul.chapterlist li。
//     站点目录默认倒序（最新在前），统一翻成阅读顺序（第1话在前）。
//  3. 章节页内联 __cr.init({...}) 数据：start_var/end_var 页码范围，
//     chapter_addr_original + image_suffix + comic_size 拼出图片地址，
//     域名取 domain 字段（实测 yyhao.com → https://mhpic.yyhao.com/comic/）。
//  4. 图片实测 200 image/jpeg（353KB），中文路径 encodeURI 或直接拼接都可访问。
//  5. 封面按 comic_id 补零到 9 位、三段切分；站点 API 的 cover_img 字段可能比拼的更准。
var baseUrl = 'https://m.zymk.cn';
var mobileUA = 'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
var coverRoot = 'https://chapter-cover.yyhao.com/file/cover';
var picHost = 'https://mhpic.yyhao.com/comic/';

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

function fullUrl(u) {
    var s = String(u || '').trim();
    if (!s || s.indexOf('space.gif') >= 0) return null;
    if (s.indexOf('//') === 0) return 'https:' + s;
    if (s.indexOf('http') === 0) return s;
    return baseUrl + (s.charAt(0) === '/' ? s : '/' + s);
}

// comic_id 补零到 9 位，三段切分：/cover/000/001/966.jpg-300x400
function coverUrl(id) {
    var s = String(id || '');
    while (s.length < 9) s = '0' + s;
    return coverRoot + '/' + s.slice(0, 3) + '/' + s.slice(3, 6) + '/' + s.slice(6, 9) + '.jpg-300x400';
}

function pad2(n) {
    n = parseInt(n, 10);
    return n < 10 ? '0' + n : '' + n;
}

var CATEGORIES = [
    ['全部', 'all'], ['热血', '5'], ['搞笑', '6'], ['玄幻', '7'], ['生活', '8'],
    ['恋爱', '9'], ['动作', '10'], ['战争', '12'], ['历史', '16'], ['穿越', '17'],
    ['后宫', '18'], ['都市', '20'], ['漫改', '22'], ['连载', '23'], ['完结', '24'],
    ['少男', '25'], ['少女', '26'], ['青年', '27'], ['修真', '53'], ['霸总', '62'],
    ['古风', '63'], ['游戏', '64'], ['武侠', '66']
];

// 从 __cr.init 数据里拼出整章图片 URL
function extractImages(html) {
    var s = String(html || '');
    var range = /start_var\s*:\s*(\d+)\s*,\s*end_var\s*:\s*(\d+)/.exec(s);
    if (!range) return [];
    var start = parseInt(range[1], 10), end = parseInt(range[2], 10);
    if (end < start) return [];

    var host = picHost;
    var dm = /domain\s*:\s*"([^"]+)"/.exec(s);
    if (dm && dm[1]) host = 'https://mhpic.' + dm[1] + '/comic/';

    var addr = null, suffix = null;
    var am = /chapter_addr_original\s*:\s*"([^"]*)"/.exec(s);
    if (am && am[1]) {
        addr = am[1];
        var sm = /image_suffix\s*:\s*"([^"]*)"/.exec(s);
        var cm = /comic_size\s*:\s*"([^"]*)"/.exec(s);
        suffix = (sm && sm[1] ? sm[1] : '.jpg') + (cm && cm[1] ? cm[1] : '-zymk.middle');
    } else {
        var tm = /chapter_image\s*:\s*\{[^}]*?middle\s*:\s*"([^"]+)"/.exec(s);
        if (tm && tm[1]) {
            var tpl = tm[1], p = tpl.indexOf('$$');
            if (p >= 0) {
                addr = tpl.slice(0, p);
                suffix = tpl.slice(p + 2).replace(/\.webp$/i, '');
            }
        }
    }
    if (!addr || !suffix) return [];
    var images = [];
    for (var n = start; n <= end; n++) {
        images.push(host + encodeURI(addr) + n + suffix);
    }
    return images;
}

var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 127,
            title: '知音漫客',
            baseUrl: baseUrl,
            hosts: ['zymk.cn', 'm.zymk.cn', 'yyhao.com'],
            cidRegex: '(\\d+)'
        });
    }

    getUrl(cid) {
        return baseUrl + '/' + cid + '/';
    }

    /* ---------------- 列表（搜索/分类共用 API 解析） ---------------- */

    parseApiList(html) {
        var json = null;
        try { json = JSON.parse(String(html || '')); } catch (e) { return []; }
        var items = (json && json.data && json.data.page && json.data.page.comic_list) || [];
        var list = [];
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            var cid = String(it.comic_id || '');
            if (!cid || !it.comic_name) continue;
            var last = (it.last_chapter && it.last_chapter.name) || '';
            list.push({
                cid: cid,
                title: it.comic_name,
                cover: fullUrl(it.cover_img) || coverUrl(cid),
                update: last ? ('更新至 ' + last) : null,
                author: it.author || null,
                intro: it.comic_feature || null
            });
        }
        return list;
    }

    getSearchRequest(keyword, page) {
        var p = parseInt(page, 10);
        if (!(p >= 1)) p = 1;
        return {
            url: baseUrl + '/apinew/getsortlist_new?key=' + encodeURIComponent(keyword) +
                '&page=' + p + '&client-type=wap',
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
            // type=题材，sort=排序，两个维度实测都能叠加
            format: baseUrl + '/apinew/getsortlist_new?type={subject}&sort={order}&page={page}&client-type=wap',
            subject: subject,
            order: [
                { title: '人气', value: 'click' },
                { title: '更新', value: 'date' },
                { title: '热门', value: 'hot' },
                { title: '评分', value: 'score' }
            ]
        };
    }

    getCategoryRequest(format, page) {
        var f = String(format || '');
        var tm = /type=([^&]*)/.exec(f);
        var type = tm ? tm[1] : 'all';
        var om = /sort=([^&]*)/.exec(f);
        var order = om && om[1] ? om[1] : 'click';
        var pm = /page=(\d+)/.exec(f);
        var p = pm ? parseInt(pm[1], 10) : parseInt(page, 10);
        if (!(p >= 1)) p = 1;
        return {
            url: baseUrl + '/apinew/getsortlist_new?type=' + encodeURIComponent(type) +
                '&sort=' + encodeURIComponent(order) + '&page=' + p + '&client-type=wap',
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
        var title = body.text('h1.name');
        if (!title) return null;

        var cover = body.attr('.comic-info img', 'data-src') || body.src('.comic-info img');
        cover = fullUrl(cover) || coverUrl(cid);

        var author = body.text('span.author') || null;
        var intro = body.text('.comic-detail p.content') || null;

        var tags = [];
        var tagNodes = body.select('ul.tags-box li.tags a');
        for (var i = 0; i < tagNodes.length; i++) {
            var t = (tagNodes[i].text() || '').trim();
            if (t && tags.indexOf(t) < 0) tags.push(t);
        }

        var status = null;
        var st = body.text('ul.tags-box li');
        if (st && st.indexOf('完结') >= 0) status = '完结';

        var update = body.text('#updateTime') || null;

        return {
            title: title,
            cover: cover,
            author: author,
            intro: intro,
            status: status,
            update: update,
            finish: status === '完结',
            tags: tags
        };
    }

    /* ---------------- 章节 ---------------- */

    getChapterRequest(html, cid) {
        return { url: this.getUrl(cid), headers: htmlHeaders() };
    }

    parseChapter(html, comicJson) {
        var body = DOM(html);
        var lis = body.select('ul.chapterlist li');
        var out = [];
        for (var i = 0; i < lis.length; i++) {
            var a = lis[i].select('a.chapterBtn');
            if (!a.length) a = lis[i].select('a');
            if (!a.length) continue;
            var href = a[0].href();
            var title = a[0].text();
            if (!href || !title) continue;
            var cid = (comicJson && comicJson.cid) ? String(comicJson.cid).replace(/[^0-9]/g, '') : '';
            if (href.indexOf('http') === 0) {
                // 绝对 URL：去掉域名与 cid 前缀，只留相对 path 供 getImagesRequest 拼接
                out.push({ title: title, path: href.replace(baseUrl, '').replace(/^\/+/, '') });
            } else {
                if (href.indexOf('./') === 0) href = href.slice(2);
                href = href.replace(/^\/+/, '');
                // 站点 href 是「56585.html」这种缺 cid 的裸文件名，必须补上 /<cid>/，
                // 否则 getImagesRequest 拼成 /56585.html 会 404（App 打开章节报解析错误）。
                if (href.indexOf('/') < 0 && cid) href = cid + '/' + href;
                out.push({ title: title, path: href });
            }
        }
        // 站点 DOM 本来就是最新在前（倒序），保持原样输出，不翻转。
        return out;
    }

    /* ---------------- 图片 ---------------- */

    getImagesRequest(cid, path) {
        var url = baseUrl + '/' + String(path || '').replace(/^\/+/, '');
        return { url: url, headers: htmlHeaders() };
    }

    parseImages(html, chapterJson) {
        var urls = extractImages(html);
        var list = [];
        for (var i = 0; i < urls.length; i++) {
            list.push({ url: urls[i], lazy: false, headers: imageHeaders() });
        }
        if (!list.length) log('[images] 知音漫客: 未解出图片 path=' + ((chapterJson && chapterJson.path) || ''));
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
        return DOM(html).text('#updateTime') || null;
    }
})());
