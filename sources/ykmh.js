const mHost = 'https://m.ykmh.net/';
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
// 对齐 Venera ykmh.js：章节页/图片阶段用 iPhone Safari UA（该 UA 下站点图片链路更稳）
const IMG_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1';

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
            headers: { referer: mHost + '/', 'user-agent': IMG_UA }
        };
    }

    parseImages(html) {
        var list = [];
        // 对齐 Venera ykmh.js：相对路径一律拼主站 m.ykmh.net，不用 pageImage 里的 CF 图床域名
        // （图床域名是 Cloudflare，国内直连慢/易被拦；主站同域更快更稳）。
        function full(u) {
            u = String(u || '').trim();
            if (!u) return '';
            if (u.indexOf('http') === 0) return u;
            if (u.indexOf('//') === 0) return 'https:' + u;
            return mHost.replace(/\/$/, '') + (u.indexOf('/') === 0 ? u : '/' + u);
        }
        // 第一层：var chapterImages = [...]
        var m = /var chapterImages\s*=\s*(\[[\s\S]*?]);/.exec(html);
        if (m) {
            try {
                var array = JSON.parse(m[1]);
                for (var i = 0; i < array.length; i++) {
                    var u = full(array[i]);
                    if (u) list.push({ url: u, lazy: false });
                }
            } catch (e) { /* 解包失败，走下一层 */ }
        }
        // 第二层：章节正文 img[src]，排除封面/头像/logo 等装饰图
        if (!list.length) {
            var body = DOM(html);
            var imgs = body.select('div#_imageList > img, div.chapter-content img, .chapter-img-box img, #cp_img img, img.chapter-img');
            for (var j = 0; j < imgs.length; j++) {
                var src = imgs[j].attr('data-src') || imgs[j].attr('data-original') || imgs[j].src() || '';
                if (!src) continue;
                if (/cover|avatar|logo|icon|banner|pageTip|default/i.test(src)) continue;
                var fu = full(src);
                if (fu) list.push({ url: fu, lazy: false });
            }
        }
        // 第三层：全页 img 兜底（同样排除装饰图）
        if (!list.length) {
            var all = DOM(html).select('img');
            for (var k = 0; k < all.length; k++) {
                var s = all[k].attr('data-src') || all[k].src() || '';
                if (!s || /cover|avatar|logo|icon|banner|pageTip|default/i.test(s)) continue;
                var f = full(s);
                if (f) list.push({ url: f, lazy: false });
            }
        }
        return list;
    }

    getHeader() {
        return { Referer: mHost + '/', 'user-agent': IMG_UA };
    }
})());
