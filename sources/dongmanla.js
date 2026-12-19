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
        // 站点分类是单一路径（/manhua/japan/ 或 /manhua/class/32/），不支持多维度叠加。
        // 这里把地区/状态/题材拆成三个独立下拉，但只有用户实际选择的那一个维度生效
        // （其余维度为「全部」空串，脚本按优先级取第一个非空维度构造 URL）。
        return {
            composite: true,
            pageSize: 20,
            format: baseUrl + '/manhua/{subject}|{area}|{progress}|p{page}',
            allValue: '',
            subject: [
                { title: '全部', value: '' },
                { title: '黑白漫', value: 'class/2191' },
                { title: '复仇', value: 'class/2190' },
                { title: '单女主', value: 'class/2189' },
                { title: '游戏竞技', value: 'class/2188' },
                { title: '多女主', value: 'class/2187' },
                { title: '家庭', value: 'class/2186' },
                { title: '青春', value: 'class/2184' },
                { title: '灵异', value: 'class/2183' },
                { title: '总裁', value: 'class/2182' },
                { title: '言情', value: 'class/2181' },
                { title: '合集', value: 'class/2180' },
                { title: '西方', value: 'class/2179' },
                { title: '橘里橘气', value: 'class/2178' },
                { title: '非人类', value: 'class/2177' },
                { title: '仙侠', value: 'class/2176' },
                { title: '未来家', value: 'class/2175' },
                { title: '2021大赛', value: 'class/2174' },
                { title: 'AA', value: 'class/2173' },
                { title: '韩国', value: 'class/2172' },
                { title: 'H', value: 'class/2171' },
                { title: '腐', value: 'class/2170' },
                { title: '舰娘', value: 'class/2169' },
                { title: '福瑞', value: 'class/2168' },
                { title: '西方魔幻', value: 'class/2167' },
                { title: '其他', value: 'class/2166' },
                { title: '高清单行', value: 'class/2165' },
                { title: 'ゆり', value: 'class/2164' },
                { title: '宅系', value: 'class/2163' },
                { title: '秀吉', value: 'class/2162' },
                { title: 'TS', value: 'class/2161' },
                { title: '泛爱', value: 'class/2160' },
                { title: '励志', value: 'class/2159' },
                { title: '生存', value: 'class/2158' },
                { title: '耽美BL', value: 'class/2157' },
                { title: '漫威', value: 'class/2156' },
                { title: '爱情，奇幻', value: 'class/2155' },
                { title: '战斗', value: 'class/2153' },
                { title: '穿越', value: 'class/117' },
                { title: 'BG', value: 'class/116' },
                { title: '异能', value: 'class/115' },
                { title: '古风', value: 'class/114' },
                { title: 'ABO', value: 'class/113' },
                { title: '架空', value: 'class/112' },
                { title: '短篇', value: 'class/111' },
                { title: '同人', value: 'class/110' },
                { title: '怪物系', value: 'class/109' },
                { title: '欢乐向', value: 'class/108' },
                { title: '美漫', value: 'class/106' },
                { title: '都市', value: 'class/105' },
                { title: '可爱', value: 'class/100' },
                { title: '恋爱', value: 'class/99' },
                { title: '轻小说', value: 'class/98' },
                { title: '欢乐', value: 'class/97' },
                { title: '惊悚', value: 'class/95' },
                { title: '纯爱', value: 'class/94' },
                { title: '唯美', value: 'class/93' },
                { title: '男男', value: 'class/89' },
                { title: 'BL', value: 'class/86' },
                { title: '生活', value: 'class/82' },
                { title: '脑洞', value: 'class/81' },
                { title: '扶她', value: 'class/62' },
                { title: '武侠', value: 'class/56' },
                { title: '东方', value: 'class/53' },
                { title: '音乐舞蹈', value: 'class/52' },
                { title: '少年', value: 'class/49' },
                { title: '青年', value: 'class/48' },
                { title: '机战', value: 'class/47' },
                { title: '侦探', value: 'class/46' },
                { title: '职场', value: 'class/45' },
                { title: '颜艺', value: 'class/44' },
                { title: '少女', value: 'class/43' },
                { title: '治愈', value: 'class/42' },
                { title: '性转换', value: 'class/41' },
                { title: '亲情', value: 'class/40' },
                { title: '节操', value: 'class/39' },
                { title: '百合', value: 'class/38' },
                { title: '萌系', value: 'class/37' },
                { title: '四格', value: 'class/36' },
                { title: '美食', value: 'class/35' },
                { title: '魔幻', value: 'class/34' },
                { title: '后宫', value: 'class/33' },
                { title: '热血', value: 'class/32' },
                { title: '宅腐', value: 'class/31' },
                { title: '战争', value: 'class/30' },
                { title: '历史', value: 'class/29' },
                { title: '耽美', value: 'class/27' },
                { title: '伪娘', value: 'class/26' },
                { title: '搞笑', value: 'class/25' },
                { title: '爱情', value: 'class/24' },
                { title: '神鬼', value: 'class/23' },
                { title: '魔法', value: 'class/22' },
                { title: '奇幻', value: 'class/21' },
                { title: '悬疑', value: 'class/20' },
                { title: '恐怖', value: 'class/19' },
                { title: '校园', value: 'class/18' },
                { title: '竞技', value: 'class/17' },
                { title: '格斗', value: 'class/16' },
                { title: '冒险', value: 'class/14' },
                { title: '科幻', value: 'class/13' },
                { title: '玄幻', value: 'class/12' }
            ],
            area: [
                { title: '全部', value: '' },
                { title: '日本', value: 'japan' },
                { title: '国产', value: 'guochan' },
                { title: '港台', value: 'hongkongtaiwan' },
                { title: '欧美', value: 'oumei' },
                { title: '韩漫', value: 'hanguo' },
                { title: '其他', value: 'other' }
            ],
            progress: [
                { title: '全部', value: '' },
                { title: '连载中', value: 'serial' },
                { title: '已完结', value: 'finish' }
            ]
        };
    }

    getCategoryRequest(format, page) {
        // 宿主渲染后的 format：https://m.dongman.la/manhua/{subject}|{area}|{progress}|p{page}
        // 站点不支持多维度叠加，取用户实际选择的第一个维度（其余「全部」为空串）。
        var f = String(format || '');
        var m = /\/manhua\/(.*?)\|p(\d+)$/.exec(f);
        var parts = m ? m[1].split('|') : ['', '', ''];
        var p = m ? parseInt(m[2], 10) : page;
        var chosen = '';
        for (var i = 0; i < parts.length; i++) {
            if (parts[i] && parts[i].replace(/\s/g, '')) { chosen = parts[i].replace(/\s/g, ''); break; }
        }
        // 全空（全部）→ 最近更新；否则用选中维度的路径
        if (!chosen) chosen = 'serial';
        // 站点分页：第1页 /manhua/{path}/，第2页起 /manhua/{path}/{page}.html
        var url = baseUrl + '/manhua/' + chosen + '/' + (p > 1 ? p + '.html' : '');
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

    getChapterRequest(html, cid) {
        // 宿主传 (html, cid)：第一个是详情页 HTML，第二个才是 cid。
        // 站点详情与章节同页，章节列表就在 #chapterList，这里重新请求详情页即可。
        // 注意不能把 html 当 cid 拼 URL——那会产生非法 URL 导致「解析错误」。
        var realCid = cid || '';
        if (!realCid) {
            var m = /\/manhua\/detail\/(\d+)/.exec(String(html || ''));
            realCid = m ? m[1] : '';
        }
        return { url: this.getUrl(realCid), headers: getHeaders() };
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
