const mHost = 'https://m.wmh1234.com/';
const readerHost = 'https://reader.hqread.cc/';
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36';

function pageHeaders(referer) {
    return { referer: referer || mHost, 'user-agent': UA };
}

// 图片链接绝对化
function full(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (u.indexOf('http') === 0) return u;
    if (u.indexOf('//') === 0) return 'https:' + u;
    return mHost.replace(/\/$/, '') + (u.indexOf('/') === 0 ? u : '/' + u);
}

var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 128,
            title: '漫画1234',
            baseUrl: mHost,
            hosts: ['wmh1234.com', 'mh1234.com'],
            cidRegex: 'comic/(\\d+)\\.html'
        });
    }

    getSearchRequest(keyword, page) {
        if (page !== 1) return null;
        // 只带关键词，参数越少越稳（实测带/不带 sort=update&page=1 结果一致）
        return {
            url: mHost + 'search?key=' + encodeURIComponent(keyword),
            headers: pageHeaders()
        };
    }

    parseSearch(html, page) {
        var list = [];
        var seen = {};
        try {
            var body = DOM(html);
            function add(id, title, cover) {
                id = String(id || '').trim();
                if (!id || seen[id] || !title) return;
                seen[id] = 1;
                list.push({ cid: id, title: String(title).trim(), cover: full(cover) });
            }
            // 新版卡片：article.comic-card > a.comic-card__link > img.comic-card__image[data-src] + h3.comic-card__title
            var cards = body.select('article.comic-card');
            for (var i = 0; i < cards.length; i++) {
                var href = cards[i].href('a.comic-card__link') || cards[i].href('a') || '';
                var m = /\/comic\/(\d+)\.html/.exec(href);
                if (!m) continue;
                var title = cards[i].text('h3.comic-card__title') || cards[i].text('h3');
                var cover = cards[i].attr('img.comic-card__image', 'data-src') || cards[i].attr('img', 'data-src') || cards[i].src('img');
                add(m[1], title, cover);
            }
            // 更新卡片 / 封面卡片
            var more = body.select('a.mint-update-card, a.mint-cover-card');
            for (var j = 0; j < more.length; j++) {
                var h = more[j].href() || '';
                var mm = /\/comic\/(\d+)\.html/.exec(h);
                if (mm) add(mm[1], more[j].text(), more[j].attr('img', 'data-src') || more[j].src('img'));
            }
        } catch (e) { /* 坏响应安全返回 */ }
        return list;
    }

    getUrl(cid) {
        return mHost + 'comic/' + cid + '.html';
    }

    getInfoRequest(cid) {
        return {
            url: mHost + 'comic/' + cid + '.html',
            headers: pageHeaders()
        };
    }

    parseInfo(html, cid) {
        var body = DOM(html);
        function pick(sels) {
            for (var i = 0; i < sels.length; i++) {
                var t = body.text(sels[i]);
                if (t) return t;
            }
            return '';
        }
        var cover = '';
        var coverSel = body.select('#mintWorkCover, .mint-work-cover, .comic-hero__cover img, .pic img, .cover img');
        if (coverSel.length) {
            cover = coverSel[0].attr('data-src') || coverSel[0].attr('data-original') || coverSel[0].src() || '';
        }
        return {
            title: pick(['#mintWorkTitle', '.mint-work-info h2', '.comic-hero__title', 'h1']) || cid,
            cover: full(cover),
            intro: pick(['#mintIntroPanel > div', '.mint-intro > div', '.comic-desc', '#full-des', '.comic-description']),
            author: pick(['.mint-work-info p']),
            update: ''
        };
    }

    parseChapter(html, comicJson) {
        var list = [];
        var seen = {};
        try {
            var body = DOM(html);
            function add(path, title) {
                path = String(path || '').trim();
                title = String(title || '').trim();
                if (!path || !title || seen[path]) return;
                if (title.indexOf('APP观看') >= 0 || title.indexOf('开始阅读') >= 0) return;
                seen[path] = 1;
                list.push({ title: title, path: path, group: '' });
            }
            // 只抓章节容器内的链接，绝不全页扫 a[href*="/comic/"]——
            // 长篇（如海贼王）全页有 2500+ 重复链接，会卡死宿主。
            // 新版：.mint-chapter-grid 里的 <a href="/go/{token}">
            var links = body.select('#mintChapterPanel .mint-chapter-grid a[href*="/go/"]');
            for (var i = 0; i < links.length; i++) {
                var href = links[i].href() || '';
                var m = /\/go\/([A-Za-z0-9+/=_-]+)/.exec(href);
                if (m) add(m[1], links[i].text());
            }
            // 现行结构：.mint-chapter-grid 里的 <a href="/comic/{id}/{chap}.html" data-chapter-id>
            if (!list.length) {
                var cur = body.select('#mintChapterPanel .mint-chapter-grid a[data-chapter-id]');
                for (var j = 0; j < cur.length; j++) {
                    var h = cur[j].href() || '';
                    var m2 = /\/comic\/(\d+)\/(\d+)\.html/.exec(h);
                    if (m2) add(m2[1] + '_' + m2[2], cur[j].text());
                }
            }
            // 旧版：.chapter-list a.chapter-item
            if (!list.length) {
                var old = body.select('.chapter-list a.chapter-item');
                for (var k = 0; k < old.length; k++) {
                    var ho = old[k].href() || '';
                    var m3 = /\/go\/([A-Za-z0-9+/=_-]+)/.exec(ho);
                    if (m3) add(m3[1], old[k].text('.chapter-title') || old[k].text());
                }
            }
        } catch (e) { /* 安全返回 */ }
        return list;
    }

    getImagesRequest(cid, path) {
        // 新版 token：直接读独立阅读域，一次请求拿 HTML（绕开 /go/ 跳转）
        if (/^\d+_\d+$/.test(path)) {
            // 旧版 comicId_chapId：走老章节页，OkHttp 跟随 302 后落到 /go/{token} 的 JS 跳转页
            return { url: mHost + 'comic/' + path.split('_')[0] + '/' + path.split('_')[1] + '.html', headers: pageHeaders() };
        }
        return { url: readerHost + 'r/' + path, headers: pageHeaders(mHost) };
    }

    parseImages(html) {
        var list = [];
        var s = String(html || '');
        function extract(doc) {
            var out = [];
            // 正则优先：长篇阅读页会把整本目录（2500+ 个 a 标签）塞进来，Jsoup DOM 解析会卡死。
            // 先在 .reader-content 区域内用正则取图；失败再退到全页正则；最后才用 DOM。
            try {
                var scope = String(doc || '');
                // reader-content 是 <main> 标签，内部有嵌套 div，不能用 </div> 截断；直接全页正则即可。
                // 正文图一律用 data-src/data-original；封面在 hidden 的 metadata 里用普通 src —— 只认 data-* 即可排除封面。
                var re = /<img[^>]+(?:data-src|data-original)="([^"]+)"[^>]*>/gi;
                var m;
                while ((m = re.exec(scope)) !== null) {
                    var u = m[1];
                    if (!u || /placeholder|logo|icon|cover|avatar/i.test(u)) continue;
                    var f = full(u);
                    if (f && /^https?:/.test(f) && out.indexOf(f) < 0) out.push({ url: f, lazy: false });
                }
            } catch (e) { /* 走下一层 */ }
            if (!out.length) {
                try {
                    var body = DOM(doc);
                    var imgs = body.select('.reader-content img, .reader-image, img.lazy');
                    for (var i = 0; i < imgs.length; i++) {
                        var u = imgs[i].attr('data-src') || imgs[i].attr('data-original') || imgs[i].src() || '';
                        if (!u || u.indexOf('placeholder') >= 0) continue;
                        var f = full(u);
                        if (f && /^https?:/.test(f) && out.indexOf(f) < 0) out.push({ url: f, lazy: false });
                    }
                } catch (e) { /* 安全返回 */ }
            }
            return out;
        }
        // 旧版章节页：OkHttp 跟随 302 后是 JS 跳转页，提取 reader 地址同步重取一次
        var jump = /location\.replace\("(https?:\/\/[^"]+)"\)/.exec(s);
        if (jump) {
            try {
                var r = fetch(jump[1], { headers: pageHeaders(mHost) });
                if (r && r.status === 200 && r.body) {
                    list = extract(r.body);
                    if (list.length) return list;
                }
            } catch (e) { /* 重取失败，继续用原始 html 兜底 */ }
        }
        return extract(html);
    }
})());
