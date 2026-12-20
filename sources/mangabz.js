// 站点（Cloudflare）对请求 UA 敏感：带浏览器 UA 请求章节页会返回 eval 打包的
// newImgs 完整图片直链（稳定）；不带 UA / 用桌面 UA 则返回旧的 MANGABZ_VIEWSIGN
// 签名页，需走 chapterimage.ashx + _dt 时间戳的 lazy 路径（App 内容易失败）。
// 全源统一用这个 Android Chrome UA（与 getSearchRequest 一致）。
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

function getValFromRegex(html, keyword, searchfor) {
    var m = new RegExp('var\\s+' + keyword + '\\s*=\\s*' + searchfor + '\\s*;').exec(html);
    return m ? m[1] : null;
}

// 站点把图片列表打包在 eval(function(p,a,c,k,e,d){...}) 里，解包后得到 var newImgs=[...]
function unpackMangaBZImages(html) {
    var scripts = String(html).match(/<script[^>]*>[\s\S]*?<\/script>/g) || [];
    for (var s = 0; s < scripts.length; s++) {
        var start = scripts[s].indexOf('eval(function(p,a,c,k,e,d)');
        if (start < 0) continue;
        var body = scripts[s].slice(start).replace(/^eval\(/, '');
        // 截到与开头 eval( 配对的右括号
        var depth = 0, end = -1;
        for (var i = 0; i < body.length; i++) {
            var c = body[i];
            if (c === '(') depth++;
            else if (c === ')') { depth--; if (depth < 0) { end = i; break; } }
        }
        if (end < 0) continue;
        body = body.slice(0, end);
        var out;
        try { out = eval('(' + body + ')'); } catch (e) { continue; }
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

// 分类：站点 /manga-list/{题材}-{状态}-{排序}/ 三维度（第1页服务端渲染 HTML，
// 后续页走 mangabz.ashx POST API）。题材/状态/排序值是站点 URL 里的数字。
var MANGABZ_CATEGORIES = {
    composite: true,
    pageSize: 21,
    format: 'https://www.mangabz.com/manga-list-{subject}-{progress}-{order}/',
    subject: [
        { title: '全部', value: '0' }, { title: '热血', value: '31' },
        { title: '恋爱', value: '26' }, { title: '校园', value: '1' },
        { title: '冒险', value: '2' }, { title: '科幻', value: '25' },
        { title: '生活', value: '11' }, { title: '悬疑', value: '17' },
        { title: '魔法', value: '15' }, { title: '运动', value: '34' }
    ],
    progress: [
        { title: '全部', value: '0' }, { title: '连载中', value: '1' }, { title: '完结', value: '2' }
    ],
    order: [
        { title: '人气', value: '10' }, { title: '更新时间', value: '2' }, { title: '上架时间', value: '18' }
    ]
};

var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 82,
            title: 'MangaBZ',
            baseUrl: 'https://www.mangabz.com/',
            hosts: ['www.mangabz.com']
        });
    }

    getSearchRequest(keyword, page) {
        var url = 'https://www.mangabz.com/search?title=' + encodeURIComponent(keyword) + '&page=' + page;
        // 站点套 Cloudflare，补齐浏览器请求头 + 禁缓存，尝试绕过对裸 OkHttp 请求的拦截
        return {
            url: url,
            headers: {
                'User-Agent': MOBILE_UA,
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
                'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                'Cache-Control': 'no-cache',
                'Referer': 'https://www.mangabz.com/'
            }
        };
    }

    parseSearch(html, page) {
        var list = [];
        var body = DOM(html);
        // 站点 2026 改版：列表项类名 .mh-item → .manga-item，
        // 内部结构也变了（.title→.manga-item-title、.mh-cover→.manga-item-cover）。
        // 优先新结构，保留旧选择器兜底。
        var nodes = body.select('.manga-item');
        var isNew = nodes.length > 0;
        if (!isNew) nodes = body.select('.mh-item');
        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            // 新结构里 .manga-item 本身就是 <a>，取自身 href；旧结构 .mh-item 内嵌 <a>
            var cid = (isNew ? node.href() : (node.attr('a', 'href') || node.href('a') || '')).trim().replace(/\//g, '');
            var title = isNew ? node.text('.manga-item-title') : node.text('.title');
            var cover = isNew ? node.attr('.manga-item-cover', 'src') : node.attr('.mh-cover', 'src');
            var update = isNew ? node.text('.manga-item-chapter') : node.text('.chapter > a');
            if (!cid || !title) continue;
            list.push({
                cid: cid,
                title: title,
                cover: cover || '',
                update: update || '',
                author: ''
            });
        }
        return list;
    }

    getUrl(cid) {
        return 'https://www.mangabz.com/' + cid + '/';
    }

    getInfoRequest(cid) {
        return { url: 'https://www.mangabz.com/' + cid + '/' };
    }

    parseInfo(html, cid) {
        var body = DOM(html);
        // 站点 2026 改版：.detail-info-* → .detail-main-*，封面在 .detail-bar-img
        var title = body.text('.detail-main-title') || body.text('.detail-info-title');
        var cover = body.src('.detail-bar-img') || body.src('.detail-info-cover');
        var intro = body.text('.detail-main-content') || body.text('.detail-info-content');
        var author = body.text('.detail-main-subtitle a') || body.text('.detail-info-tip > span > a');
        var status = body.text('.detail-list-left') || body.text('.detail-list-form-title');
        return {
            title: title,
            cover: cover,
            update: match('(..月..號 | ....-..-..)', status, 1),
            author: author,
            intro: intro,
            finish: status.indexOf('完結') >= 0 || status.indexOf('完结') >= 0
        };
    }

    parseChapter(html) {
        var list = [];
        var body = DOM(html);
        // 站点 2026 改版：章节容器 #chapterlistload > a → .detail-list > .detail-list-item > a
        var nodes = body.select('.detail-list > .detail-list-item > a');
        var isNew = nodes.length > 0;
        if (!isNew) nodes = body.select('#chapterlistload > a');
        for (var i = 0; i < nodes.length; i++) {
            var title = nodes[i].attr('title') || nodes[i].text();
            var path = (nodes[i].href() || '').trim().replace(/\//g, '');
            if (!path) continue;
            // 新结构标题是纯话号（如「1151」），补成「第1151话」更易读
            if (isNew && /^\d+$/.test(title)) title = '第' + title + '话';
            list.push({ title: title, path: path });
        }
        // 站点原始已是倒序（最新在前，与本项目其他源一致），不要再 reverse。
        // 旧代码 isNew 时 reverse 了一次，导致变成正序（第1话在前），与其他源排序不一致。
        // 保留站点原样（含分卷/番外混排，不擅自按话号重排，避免破坏分组结构）。
        return list;
    }

    getCategories() {
        return MANGABZ_CATEGORIES;
    }

    getCategoryRequest(format, page) {
        var f = String(format || '');
        // 从宿主替换后的 URL 里取三维度值：/manga-list-{subject}-{progress}-{order}/
        var m = /manga-list-(\d+)-(\d+)-(\d+)/.exec(f);
        var tagid = m ? m[1] : '0';
        var status = m ? m[2] : '0';
        var sort = m ? m[3] : '10';
        var p = parseInt(page, 10) || 1;
        if (p <= 1) {
            // 第1页：服务端渲染 HTML，直接请求页面
            return { url: f, headers: { 'User-Agent': MOBILE_UA, 'Referer': 'https://www.mangabz.com/' } };
        }
        // 后续页：站点用 ashx POST API 分页
        return {
            url: 'https://www.mangabz.com/mangabz.ashx?d=' + Date.now(),
            method: 'POST',
            body: 'action=getclasscomics&pageindex=' + p + '&pagesize=21&tagid=' + tagid +
                '&status=' + status + '&sort=' + sort,
            headers: {
                'User-Agent': MOBILE_UA,
                'Referer': f,
                'X-Requested-With': 'XMLHttpRequest',
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
            }
        };
    }

    parseCategory(html, page) {
        var list = [];
        var s = String(html || '');
        // 后续页：ashx 返回 JSON
        if (s.charAt(0) === '{' || s.indexOf('"UpdateComicItems"') >= 0) {
            try {
                var data = JSON.parse(s);
                var items = data.UpdateComicItems || [];
                for (var i = 0; i < items.length; i++) {
                    var it = items[i];
                    if (!it.UrlKey) continue;
                    list.push({
                        cid: it.UrlKey,
                        title: it.Title || '',
                        cover: it.ShowPicUrlB || it.ShowConver || '',
                        update: it.LastUpdateTime || ''
                    });
                }
            } catch (e) { /* JSON 坏响应，返回空 */ }
            return list;
        }
        // 第1页：服务端渲染 HTML
        var body = DOM(s);
        var nodes = body.select('div.manga-i-list > div.manga-i-list-item');
        for (var j = 0; j < nodes.length; j++) {
            var node = nodes[j];
            var cid = match('([\\w-]+)/', node.attr('a', 'href') || '', 1);
            if (!cid) continue;
            list.push({
                cid: cid,
                title: node.text('p.manga-i-list-title') || '',
                cover: node.attr('img.manga-i-cover', 'src') || '',
                update: ''
            });
        }
        return list;
    }

    getImagesRequest(cid, path) {
        return {
            url: 'https://www.mangabz.com/' + path + '/',
            headers: {
                'User-Agent': MOBILE_UA,
                'Referer': 'https://www.mangabz.com/' + (cid || '') + '/'
            }
        };
    }

    parseImages(html, chapterJson) {
        var list = [];
        // 站点 2026 改版：图片列表打包在 eval(function(p,a,c,k,e,d){...}) 里，
        // 解包后得到 var newImgs=[...]（完整 https URL，无需额外签名）。
        var unpacked = unpackMangaBZImages(html);
        if (unpacked.length) {
            for (var i = 0; i < unpacked.length; i++) {
                if (unpacked[i].indexOf('http') !== 0) continue;
                list.push({ url: unpacked[i], lazy: false, headers: { Referer: 'https://www.mangabz.com/' } });
            }
            return list;
        }
        // 旧结构兜底：MANGABZ_VIEWSIGN 签名 + chapterimage.ashx
        var chapter = chapterJson;
        if (typeof chapter === 'string') {
            try { chapter = JSON.parse(chapter) || {}; } catch (e) { chapter = {}; }
        }
        chapter = chapter || {};
        try {
            var mid = getValFromRegex(html, 'MANGABZ_MID', '(\\w+)');
            var cid = getValFromRegex(html, 'MANGABZ_CID', '(\\w+)');
            var sign = getValFromRegex(html, 'MANGABZ_VIEWSIGN', '"(\\w+)"');
            var pageCount = parseInt(getValFromRegex(html, 'MANGABZ_IMAGE_COUNT', '(\\d+)'), 10);
            var path = chapter.path || '';
            for (var j = 1; j <= pageCount; j++) {
                var url = 'https://www.mangabz.com/' + path + '/chapterimage.ashx?cid=' + cid +
                    '&page=' + j + '&key=&_cid=' + cid + '&_mid=' + mid +
                    '&_sign=' + sign + '&_dt=';
                list.push({ url: url, lazy: true });
            }
        } catch (e) {
            // ignore
        }
        return list;
    }

    getLazyRequest(url) {
        var d = new Date();
        function p(n) { return n < 10 ? '0' + n : '' + n; }
        var dateStr = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
            '+' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
        var path = match('mangabz\\.com/([^/]+)/chapterimage', url, 1);
        return {
            url: url + dateStr,
            headers: {
                Referer: 'https://www.mangabz.com/' + (path ? path : '') + '/',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/80.0.3987.149 Safari/537.36'
            }
        };
    }

    parseLazy(html, url) {
        var image = String(evalDecrypt(html)).split(',')[0];
        return image;
    }

    getCheckRequest(cid) {
        return this.getInfoRequest(cid);
    }

    parseCheck(html) {
        return match('(..月..號 | ....-..-..)', DOM(html).text('.detail-list-form-title'), 1);
    }

    getHeader() {
        return { 'User-Agent': MOBILE_UA, Referer: 'https://www.mangabz.com/' };
    }
})());
