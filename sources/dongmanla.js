// 动漫啦（m.dongman.la）——2026-10 改版后 v3 结构。
// 参考 Venera 源(token1008/venera-cn-64bit: dongmanla.js)的解析逻辑，
// 但选择器按当前站点实测重写（Venera 源旧选择器 .dml-list-title 已失效）。
var baseUrl = 'https://m.dongman.la';
var mobileUA = 'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

function getHeaders(referer) {
    return {
        'User-Agent': mobileUA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        Referer: referer || baseUrl + '/'
    };
}

// 站点对无封面条目输出截断 URL（如 .../uploads/ 无文件名），只接受末段带扩展名的真图
function fixCover(url) {
    if (!url) return '';
    var s = String(url).split(/[?#]/)[0];
    var last = s.substring(s.lastIndexOf('/') + 1);
    return last.indexOf('.') > 0 ? String(url) : '';
}

// 详情页 cid 是 /manhua/detail/{id}/，章节 path 由 getChapterRequest 拼
function cidFromHref(href) {
    var m = /\/manhua\/detail\/(\d+)/.exec(href || '');
    return m ? m[1] : '';
}

var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 122,
            title: '动漫啦',
            baseUrl: baseUrl,
            hosts: ['dongman.la'],
            cidRegex: '(\\d+)'
        });
    }

    getUrl(cid) {
        return baseUrl + '/manhua/detail/' + cid + '/';
    }

    getSearchRequest(keyword, page) {
        // 新版搜索路径 so/ 与 search/?key= 都可，so/ 支持分页 {page}.html
        var url = page <= 1
            ? baseUrl + '/manhua/so/' + encodeURIComponent(keyword) + '/'
            : baseUrl + '/manhua/so/' + encodeURIComponent(keyword) + '/' + page + '.html';
        return { url: url, headers: getHeaders() };
    }

    parseSearch(html, page) {
        var list = [];
        var body = DOM(html);
        // 新版列表：ul.divide-y > li，标题在 h2 > a[title]，封面 img[data-cover]
        var nodes = body.select('ul.divide-y > li');
        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            var href = node.href('h2 a') || node.href('a[title]');
            var cid = cidFromHref(href);
            if (!cid) continue;
            var title = node.text('h2 a') || node.attr('a[title]', 'title');
            if (!title) continue;
            var cover = fixCover(node.src('img[data-cover]') || node.src('img'));
            list.push({
                cid: cid,
                title: title.trim(),
                cover: cover,
                update: node.text('.text-xs') || null,
                author: null
            });
        }
        return list;
    }

    // 分类：题材/地区/状态映射到站点路径，全部走 manhua/ 下固定分类
    getCategories() {
        return {
            composite: true,
            pageSize: 20,
            format: baseUrl + '/manhua/{subject}/p{page}',
            allValue: '',
            subject: [
                { title: '全部', value: '' },
                { title: '日本', value: 'japan' },
                { title: '港台', value: 'hongkongtaiwan' },
                { title: '欧美', value: 'oumei' },
                { title: '国产', value: 'guochan' },
                { title: '韩漫', value: 'hanguo' },
                { title: '连载中', value: 'serial' },
                { title: '已完结', value: 'finish' },
                { title: '热血', value: 'class/32' },
                { title: '恋爱', value: 'class/24' },
                { title: '校园', value: 'class/18' },
                { title: '格斗', value: 'class/16' },
                { title: '竞技', value: 'class/17' },
                { title: '恐怖', value: 'class/19' },
                { title: '悬疑', value: 'class/20' },
                { title: '奇幻', value: 'class/21' },
                { title: '魔法', value: 'class/22' },
                { title: '神鬼', value: 'class/23' },
                { title: '搞笑', value: 'class/25' },
                { title: '耽美', value: 'class/27' },
                { title: '历史', value: 'class/29' },
                { title: '战争', value: 'class/30' },
                { title: '后宫', value: 'class/33' },
                { title: '魔幻', value: 'class/34' },
                { title: '美食', value: 'class/35' },
                { title: '萌系', value: 'class/37' },
                { title: '百合', value: 'class/38' },
                { title: '治愈', value: 'class/42' },
                { title: '少女', value: 'class/43' },
                { title: '职场', value: 'class/45' },
                { title: '侦探', value: 'class/46' },
                { title: '机战', value: 'class/47' },
                { title: '青年', value: 'class/48' },
                { title: '少年', value: 'class/49' },
                { title: '生活', value: 'class/82' },
                { title: '腐漫', value: 'class/83' }
            ]
        };
    }

    getCategoryRequest(format, page) {
        // 站点分页规则：第1页为 /manhua/{subject}/，第2页起为 /manhua/{subject}/{page}.html
        // 宿主渲染后的 format 形如 https://m.dongman.la/manhua/class/32/p1
        var f = String(format || '');
        var m = /\/manhua\/(.+?)\/p(\d+)$/.exec(f);
        var subject = m ? m[1] : '';
        var p = m ? parseInt(m[2], 10) : page;
        // 空主题（全部）→ 最近更新列表
        if (!subject || subject === '/') subject = 'serial';
        var url = baseUrl + '/manhua/' + subject + '/' + (p > 1 ? p + '.html' : '');
        return { url: url, headers: getHeaders() };
    }

    parseCategory(html, page) {
        return this.parseSearch(html, page);
    }

    getInfoRequest(cid) {
        return { url: this.getUrl(cid), headers: getHeaders() };
    }

    parseInfo(html, cid) {
        var body = DOM(html);
        var title = body.text('h1[itemprop="name"]') || body.text('h1');
        var cover = fixCover(body.src('img[alt*="封面"]') || body.src('.detail-main-cover img'));

        // 作者：<a href="/manhua/author/...">作者名</a>（在 detail-meta 里）
        var author = '';
        var authorNodes = body.select('.detail-meta a[href*="/author/"]');
        if (authorNodes.length) author = (authorNodes[0].text() || '').trim();

        // 题材标签：detail-facts 与 detail-meta 里的分类链接
        var tags = [];
        var tagNodes = body.select('.detail-facts a[href*="/class/"]');
        for (var t = 0; t < tagNodes.length; t++) {
            var tv = (tagNodes[t].text() || '').trim();
            if (tv) tags.push(tv);
        }
        var tagNodes2 = body.select('.detail-meta a[href*="/class/"]');
        for (var t2 = 0; t2 < tagNodes2.length; t2++) {
            var tv2 = (tagNodes2[t2].text() || '').trim();
            if (tv2 && tags.indexOf(tv2) < 0) tags.push(tv2);
        }

        var intro = body.text('.detail-description p[itemprop="description"]') || body.text('.detail-description p');
        var finishText = body.text('.status-pill') || '';
        var update = body.text('.detail-meta:last-child') || '';

        return {
            title: title,
            cover: cover,
            author: author,
            intro: intro,
            update: update,
            finish: finishText.indexOf('完结') >= 0 || finishText.indexOf('完結') >= 0,
            tags: tags
        };
    }

    getChapterRequest(cid) {
        // XCimoc 详情与章节同页：章节列表在详情页 #chapterList
        return { url: this.getUrl(cid), headers: getHeaders() };
    }

    parseChapter(html, cid) {
        var body = DOM(html);
        var nodes = body.select('#chapterList > a');
        var list = [];
        for (var i = 0; i < nodes.length; i++) {
            var href = nodes[i].href() || '';
            var m = /\/manhua\/chapter\/\d+\/(\d+)/.exec(href);
            if (!m) continue;
            var title = (nodes[i].text() || '').trim();
            if (!title) continue;
            list.push({ title: title, path: m[1] });
        }
        // 站点默认降序，翻转为阅读顺序（第1话在前）
        return list.reverse();
    }

    getImagesRequest(cid, path) {
        // path 是章节 id；all.html 一次拿到整话图片
        return {
            url: baseUrl + '/manhua/chapter/' + cid + '/' + path + '/all.html',
            headers: getHeaders(this.getUrl(cid))
        };
    }

    parseImages(html) {
        // 图片在 img[data-src]（懒加载）或 img[src]，域名 img.dongman.la
        var list = [];
        var seen = {};
        var nodes = DOM(html).select('img[data-src], img[src]');
        for (var i = 0; i < nodes.length; i++) {
            var url = nodes[i].attr('data-src') || nodes[i].src();
            if (!url || url.indexOf('img.dongman.la') < 0) continue;
            if (seen[url]) continue;
            seen[url] = true;
            list.push({ url: url, headers: getHeaders() });
        }
        return list;
    }

    getHeader() {
        return getHeaders();
    }
})());
