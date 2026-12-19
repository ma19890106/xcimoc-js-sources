// 极速漫画（m.1kkk.com）——与 dm5（动漫屋）同源同后端，2026-12 实测。
//
// 关键实测结论（不要凭 Venera 旧源推断）：
//  1. 必须走移动站 m.1kkk.com + 移动 UA；PC 站 www.1kkk.com 的 /search 会 302，
//     且图片 CDN 对 www 域名的 Referer 直接 404（只有 m.1kkk.com 的 Referer 放行）。
//  2. 章节列表是**服务端渲染**的，就在详情页里（ul.detail-list-select > li > a.chapteritem），
//     两种模板：带封面的 detail-list-2（长篇）与纯文本 detail-list-1（短篇）。
//     之前「拿不到章节列表」是因为拿 /manhua432/（海贼王）测的——该漫画在站点被屏蔽
//     （dm5.ashx?action=getfirstchapterurl 返回「该漫画已屏蔽」），页面不渲染目录。
//  3. 输出统一为倒序（最新在前）：站点按钮文案就是当前 DOM 顺序，正序=DOM 升序需翻转，倒序=已降序。
//  4. 图片在章节页的 eval(function(p,a,c,k,e,d){...}) 里，解包取 newImgs；
//     URL 自带 cid/key/uk/hkey/t 签名，且强校验 Referer 必须是 m.1kkk.com。
//  5. 站点有付费墙：较新的章节会返回 win-pay 页（需登录 + 次元币），脚本层无法绕过，
//     parseImages 返回空数组并打日志。
//  6. 分类 URL 段顺序固定为 area → tag → st → s → p，且 tag 与 area 顺序不能颠倒
//     （/manhua-list-tag31-area36/ 会 404，/manhua-list-area36-tag31/ 才 200）。
var baseUrl = 'https://m.1kkk.com';
var mobileUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1';

// 图片 CDN 强校验 Referer，且必须是 m.1kkk.com 域。
// App 在图片阶段会先调 getImagesRequest、再调 getHeader() 兜底（同一引擎），
// 这里记住章节页 URL，让 getHeader() 也返回它，避免兜底时退回首页 Referer
// 导致部分章节首次加载失败、需手动刷新。
var lastImageReferer = baseUrl + '/';

function getHeaders(referer) {
    return {
        'User-Agent': mobileUA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        Referer: referer || baseUrl + '/'
    };
}

// /manhua33771/ → 33771
function cidFromHref(href) {
    var m = /\/manhua(\d+)/.exec(String(href || ''));
    return m ? m[1] : '';
}

// /ch1-426475/ → ch1-426475；/other712138/ → other712138
function pathFromHref(href) {
    var s = String(href || '');
    var q = s.indexOf('?');
    if (q > 0) s = s.substring(0, q);
    s = s.replace(/^https?:\/\/[^\/]+/, '');
    s = s.replace(/^\//, '').replace(/\/$/, '');
    return s;
}

function pad2(n) {
    n = parseInt(n, 10);
    return n < 10 ? '0' + n : '' + n;
}

// 站点时间文案：今天 15:02 / 昨天 16:38 / 2021-12-17 / 11-11
function normalizeUpdate(text) {
    if (!text) return null;
    var t = String(text).replace(/\s+/g, ' ').trim();
    if (!t) return null;
    var d = new Date();
    if (t.indexOf('今天') >= 0 || t.indexOf('分钟前') >= 0 || t.indexOf('小时前') >= 0) {
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }
    if (t.indexOf('昨天') >= 0) {
        d.setDate(d.getDate() - 1);
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }
    if (t.indexOf('前天') >= 0) {
        d.setDate(d.getDate() - 2);
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }
    var m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
    if (m) return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]);
    var m2 = /(\d{1,2})-(\d{1,2})/.exec(t);
    if (m2) return d.getFullYear() + '-' + pad2(m2[1]) + '-' + pad2(m2[2]);
    return t;
}

// 分类题材（站点 PC 端 <dl id="tags"> 的 data-id 实测值）
var SUBJECT_TITLES = [
    '热血', '恋爱', '校园', '冒险', '后宫', '科幻', '战争', '悬疑', '推理',
    '搞笑', '奇幻', '神鬼', '历史', '同人', '运动', '绅士', '机甲'
];

// 解包章节页里的 eval(function(p,a,c,k,e,d){...})，取 newImgs 数组
function unpackImages(html) {
    var scripts = String(html || '').match(/<script[^>]*>[\s\S]*?<\/script>/g) || [];
    for (var s = 0; s < scripts.length; s++) {
        var start = scripts[s].indexOf('eval(function(p,a,c,k,e,d)');
        if (start < 0) continue;
        var body = scripts[s].slice(start).replace(/^eval\(/, '');
        // 截到与开头 eval( 配对的右括号
        var depth = 0, end = -1;
        for (var i = 0; i < body.length; i++) {
            var c = body.charAt(i);
            if (c === '(') depth++;
            else if (c === ')') { depth--; if (depth < 0) { end = i; break; } }
        }
        if (end < 0) continue;
        var out;
        try { out = eval('(' + body.slice(0, end) + ')'); } catch (e) { continue; }
        var m = /newImgs\s*=\s*(\[[\s\S]*?\])/.exec(out);
        if (!m) continue;
        var urls = [];
        var re = /'([^']+)'/g, mm;
        while ((mm = re.exec(m[1])) !== null) {
            if (mm[1].indexOf('http') === 0) urls.push(mm[1]);
        }
        if (urls.length) return urls;
    }
    return [];
}

var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 123,
            title: '极速漫画',
            baseUrl: baseUrl,
            hosts: ['1kkk.com', 'm.1kkk.com', 'www.1kkk.com'],
            cidRegex: '(\\d+)'
        });
    }

    getUrl(cid) {
        return baseUrl + '/manhua' + cid + '/';
    }

    /* ---------------- 搜索 ---------------- */

    getSearchRequest(keyword, page) {
        var p = parseInt(page, 10);
        if (!(p >= 1)) p = 1;
        return {
            url: baseUrl + '/search?title=' + encodeURIComponent(keyword) + '&language=1&page=' + p,
            headers: getHeaders()
        };
    }

    parseSearch(html, page) {
        var list = [];
        var body = DOM(html);
        var nodes = body.select('ul.book-list > li');
        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            var href = node.href('.book-list-cover a') || node.href('.book-list-info a');
            var cid = cidFromHref(href);
            if (!cid) continue;
            var title = node.text('.book-list-info-title');
            if (!title) continue;
            list.push({
                cid: cid,
                title: title,
                cover: node.src('.book-list-cover-img') || null,
                update: null,
                author: null
            });
        }
        return list;
    }

    /* ---------------- 分类 ---------------- */

    getCategories() {
        return {
            composite: true,
            pageSize: 21,
            // 段顺序必须是 area → tag → st → s → p（tag 在 area 前会 404）。
            // 各维度的 value 自带段名前缀（-area36 / -tag31 / -st1 / -s10），「全部」为空串，
            // 这样即使宿主不调 getCategoryRequest、直接 GET 渲染后的 format，空段也会自然省略。
            format: baseUrl + '/manhua-list{area}{subject}{progress}{order}-p{page}/',
            subject: [
                { title: '全部', value: '' },
                { title: '热血', value: '-tag31' },
                { title: '恋爱', value: '-tag26' },
                { title: '校园', value: '-tag1' },
                { title: '冒险', value: '-tag2' },
                { title: '后宫', value: '-tag8' },
                { title: '科幻', value: '-tag25' },
                { title: '战争', value: '-tag12' },
                { title: '悬疑', value: '-tag17' },
                { title: '推理', value: '-tag33' },
                { title: '搞笑', value: '-tag37' },
                { title: '奇幻', value: '-tag14' },
                { title: '神鬼', value: '-tag20' },
                { title: '历史', value: '-tag4' },
                { title: '同人', value: '-tag30' },
                { title: '运动', value: '-tag34' },
                { title: '绅士', value: '-tag36' },
                { title: '机甲', value: '-tag40' }
            ],
            area: [
                { title: '全部', value: '' },
                { title: '港台', value: '-area35' },
                { title: '日韩', value: '-area36' },
                { title: '大陆', value: '-area37' },
                { title: '欧美', value: '-area52' }
            ],
            progress: [
                { title: '全部', value: '' },
                { title: '连载', value: '-st1' },
                { title: '完结', value: '-st2' }
            ],
            order: [
                { title: '热门人气', value: '-s10' },
                { title: '更新时间', value: '-s2' },
                { title: '最新上架', value: '-s18' }
            ]
        };
    }

    getCategoryRequest(format, page) {
        // 宿主渲染后的 format：.../manhua-list-area36-tag31-st1-s10-p2/
        // 空值段必须整段省略（manhua-list-area-tag-st-s-p1/ 会 404），所以重新拼。
        var f = String(format || '');
        var area = match('-area(\\d*)(?=-|$)', f, 1) || '';
        var tag = match('-tag(\\d*)(?=-|$)', f, 1) || '';
        var st = match('-st(\\d*)(?=-|$)', f, 1) || '';
        var s = match('-s(\\d*)(?=-p\\d)', f, 1) || '';
        var p = match('-p(\\d+)', f, 1);
        var pg = p ? parseInt(p, 10) : parseInt(page, 10);
        if (!(pg >= 1)) pg = 1;
        var url = baseUrl + '/manhua-list';
        if (area) url += '-area' + area;
        if (tag) url += '-tag' + tag;
        if (st) url += '-st' + st;
        if (s) url += '-s' + s;
        url += '-p' + pg + '/';
        return { url: url, headers: getHeaders() };
    }

    parseCategory(html, page) {
        var list = [];
        var body = DOM(html);
        var nodes = body.select('ul.manga-list-2 > li');
        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            var href = node.href('.manga-list-2-title a') || node.href('.manga-list-2-cover a');
            var cid = cidFromHref(href);
            if (!cid) continue;
            var title = node.text('.manga-list-2-title a');
            if (!title) continue;
            var tip = node.text('.manga-list-2-tip') || '';
            tip = tip.replace(/^最新\s*/, '');
            list.push({
                cid: cid,
                title: title,
                cover: node.src('.manga-list-2-cover-img') || null,
                update: tip || null,
                author: null
            });
        }
        return list;
    }

    /* ---------------- 详情 ---------------- */

    getInfoRequest(cid) {
        return { url: this.getUrl(cid), headers: getHeaders(baseUrl + '/') };
    }

    parseInfo(html, cid) {
        var body = DOM(html);
        var title = body.text('.detail-main-info-title') || '';

        var author = body.text('.detail-main-info-author a');
        if (!author) {
            author = (body.text('.detail-main-info-author') || '').replace(/^作者[:：]\s*/, '');
        }

        // 站点对部分漫画（海贼王、一拳超人等）版权下架：页面不渲染目录，
        // 而是插入跳转第三方搜漫的脚本。这几个标记正常页都没有，命中即给出明确提示。
        var rawHtml = String(html || '');
        if (rawHtml.indexOf('不再提供') >= 0 || rawHtml.indexOf('hisoman') >= 0 ||
            rawHtml.indexOf('全网搜索') >= 0) {
            return {
                title: title,
                cover: body.src('.detail-main-cover img') || null,
                intro: '【本站已下架，请全网搜索】',
                status: null,
                update: null,
                finish: true,
                author: null,
                tags: []
            };
        }

        // 简介：页面上有完整版与折叠版两个 p.detail-desc，取最长的
        var intro = '';
        var descs = body.select('p.detail-desc');
        for (var i = 0; i < descs.length; i++) {
            var t = descs[i].text() || '';
            if (t.length > intro.length) intro = t;
        }

        // 题材标签：只保留分类 subject 里存在的题材，避免点过去提示「不支持」
        var tags = [];
        var tagNodes = body.select('.detail-main-info-class a');
        for (var k = 0; k < tagNodes.length; k++) {
            var tv = (tagNodes[k].text() || '').trim();
            if (tv && SUBJECT_TITLES.indexOf(tv) >= 0 && tags.indexOf(tv) < 0) tags.push(tv);
        }

        var status = body.text('.detail-list-title-1') || '';
        var update = normalizeUpdate(body.text('.detail-list-title-3'));

        return {
            title: title,
            cover: body.src('.detail-main-cover img') || null,
            author: author || null,
            intro: intro || null,
            status: status || null,
            update: update,
            finish: status.indexOf('完结') >= 0 || status.indexOf('完結') >= 0,
            tags: tags
        };
    }

    /* ---------------- 章节 ---------------- */

    getChapterRequest(html, cid) {
        // 宿主传 (html, cid)：第一个是详情页 HTML，第二个才是 cid。
        // 目录就在详情页里，重新请求一次详情页即可。
        var realCid = cid || '';
        if (!realCid) {
            realCid = cidFromHref(match('href="(/manhua\\d+/)"', String(html || ''), 1));
        }
        return { url: this.getUrl(realCid), headers: getHeaders(baseUrl + '/') };
    }

    parseChapter(html, comicJson) {
        var body = DOM(html);

        // 分组名：.detail-selector-item 的 onclick 里带 ul id（评论 tab 无 id，自动跳过）
        var groups = {};
        var selItems = body.select('.detail-selector-item');
        for (var i = 0; i < selItems.length; i++) {
            var on = selItems[i].attr('onclick') || '';
            var gm = /'(detail-list-select-\d+)'/.exec(on);
            if (!gm) continue;
            var gname = (selItems[i].text() || '').trim();
            if (gname) groups[gm[1]] = gname;
        }

        // 目标：漫画网站常见的倒序（最新在前）。
        // 站点按钮文案即当前 DOM 顺序：正序=DOM 升序（旧→新），需翻转；倒序=已降序，不翻。
        var domAscending = (body.text('.detail-list-title-right') || '').indexOf('正序') >= 0;

        var out = [];
        var uls = body.select('ul.detail-list-select');
        for (var u = 0; u < uls.length; u++) {
            var ul = uls[u];
            var group = groups[ul.attr('id') || ''] || '';
            var nodes = ul.select('li > a.chapteritem');
            var arr = [];
            for (var j = 0; j < nodes.length; j++) {
                var node = nodes[j];
                var path = pathFromHref(node.href());
                if (!path) continue;
                // 模板 A（detail-list-2）标题在 .detail-list-2-info-title；模板 B（detail-list-1）标题就是 a 的文本
                var ctitle = (node.text('.detail-list-2-info-title') || node.text() || '').trim();
                if (!ctitle) continue;
                var item = { title: ctitle, path: path };
                if (group) item.group = group;
                arr.push(item);
            }
            if (domAscending) arr.reverse();
            for (var k = 0; k < arr.length; k++) out.push(arr[k]);
        }

        if (!out.length) {
            // 站点对部分漫画（版权/限制）不渲染目录，属站点侧屏蔽，脚本无法绕过
            log('[chapter] 极速漫画: 未解析到章节，可能是该漫画已被站点屏蔽 cid=' +
                ((comicJson && comicJson.cid) || ''));
        }
        return out;
    }

    /* ---------------- 图片 ---------------- */

    getImagesRequest(cid, path) {
        // 章节页 URL 作为 Referer：实测 CDN 对「首页 Referer」偶发 404/超时，
        // 对「章节页 Referer」最稳定（dm5 同源源也是这个写法）。
        var chapterUrl = baseUrl + '/' + path + '/';
        lastImageReferer = chapterUrl;
        return {
            url: chapterUrl,
            headers: getHeaders(chapterUrl)
        };
    }

    parseImages(html, chapterJson) {
        var list = [];
        var urls = unpackImages(html);
        if (!urls.length) {
            if (String(html || '').indexOf('win-pay') >= 0 || String(html || '').indexOf('需付费') >= 0) {
                log('[images] 极速漫画: 该章节需登录付费阅读，脚本无法绕过 path=' +
                    ((chapterJson && chapterJson.path) || ''));
            } else {
                log('[images] 极速漫画: 未解出 newImgs path=' + ((chapterJson && chapterJson.path) || ''));
            }
            return list;
        }
        // 图片 CDN 强校验 Referer：只有 m.1kkk.com 放行，www.1kkk.com 会 404。
        // 用「当前章节页 URL」而不是首页：实测部分章节（如青之芦苇第4话）用首页 Referer
        // 会首次请求失败、刷新后才成功，改成章节页 URL 后首张即 200。
        var chapterUrl = baseUrl + '/' + ((chapterJson && chapterJson.path) || '') + '/';
        for (var i = 0; i < urls.length; i++) {
            list.push({
                url: urls[i],
                lazy: false,
                headers: { 'User-Agent': mobileUA, 'Referer': chapterUrl }
            });
        }
        return list;
    }

    /* ---------------- 其它 ---------------- */

    getHeader() {
        // 图片阶段 getImagesRequest 已把 lastImageReferer 设为章节页 URL，
        // 让兜底头与图片项/请求头一致；其它阶段仍用首页 Referer。
        return getHeaders(lastImageReferer);
    }

    getCheckRequest(cid) {
        return { url: this.getUrl(cid), headers: getHeaders(baseUrl + '/') };
    }

    parseCheck(html) {
        return normalizeUpdate(DOM(html).text('.detail-list-title-3'));
    }
})());
