const mHost = 'https://m.ykmh.net/';
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
// 对齐 Java 源 YKMH.imgBaseUrl：图片相对路径拼接的固定兜底域名
const imgBaseUrl = 'https://fm.haotuyk.top';

function extractDomainFromPageImage(html) {
    var m = /var pageImage\s*=\s*"([^"]+)"/.exec(html);
    if (m) {
        try {
            var u = new URL(m[1]);
            return u.protocol + '//' + u.host;
        } catch (e) { /* ignore */ }
    }
    return null;
}

function resolveUrl(baseDomain, url) {
    if (!baseDomain) return url;
    if (url.indexOf('http://') === 0 || url.indexOf('https://') === 0 || url.indexOf('//') === 0) {
        return url;
    }
    return url.indexOf('/') === 0 ? baseDomain + url : baseDomain + '/' + url;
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
        var list = [];
        var body = DOM(html);
        var nodes = body.select('#update_list > div.UpdateList > div');
        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            var titleNs = node.select('div.itemTxt > a');
            if (!titleNs.length) continue;
            var href = titleNs[0].href() || '';
            // 详情页链接形如 /manhua/{cid}/，尾部带斜杠，需先去掉再取最后一段
            var cidMatch = /\/manhua\/([^/]+)/.exec(href);
            var cid = cidMatch ? cidMatch[1] : href.replace(/\/+$/, '').split('/').pop();
            list.push({
                cid: cid,
                title: titleNs[0].text(),
                cover: node.attr('div.itemImg > a > img', 'src'),
                update: node.text('p.txtItme > span.date'),
                author: node.text('p > a')
            });
        }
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
        var list = [];
        // 兜底：分组节点数量可能与标题不一致，异常响应时 group 为 undefined，
        // 直接 group.select 会抛异常导致宿主报「解析错误」。逐组 try-catch 跳过坏组。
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
                    for (var i = 0; i < nodes.length; i++) {
                        var href = nodes[i].href() || '';
                        // path 去掉前导斜杠，兼容绝对 URL 与裸路径
                        var path = href.replace(/^https?:\/\/[^\/]+/, '').replace(/^\//, '');
                        if (!path) continue;
                        list.push({
                            title: nodes[i].text(),
                            path: path,
                            group: type
                        });
                    }
                } catch (e) { /* 单组异常，跳过不影响其他组 */ }
            }
        } catch (e) { /* 整体异常，返回已解析列表或空列表 */ }
        return list;
    }

    getImagesRequest(cid, path) {
        return {
            url: mHost + path,
            headers: { referer: mHost + '/', 'user-agent': UA }
        };
    }

    parseImages(html) {
        var list = [];
        // 对齐 Java 源 YKMH.parseImages：优先从 pageImage 动态提取域名，
        // 失败时回退固定 imgBaseUrl，保证相对路径图片 URL 始终能拼完整
        var baseDomain = extractDomainFromPageImage(html) || imgBaseUrl;
        var m = /var chapterImages\s*=\s*(\[[\s\S]*?]);/.exec(html);
        if (!m) return list;
        try {
            var array = JSON.parse(m[1]);
            for (var i = 0; i < array.length; i++) {
                var url = String(array[i]);
                var fullUrl = url.indexOf('http') === 0 ? url : resolveUrl(baseDomain, url);
                list.push({ url: fullUrl, lazy: false });
            }
        } catch (e) {
            // ignore
        }
        return list;
    }

    getHeader() {
        return { Referer: mHost + '/', 'user-agent': UA };
    }
})());
