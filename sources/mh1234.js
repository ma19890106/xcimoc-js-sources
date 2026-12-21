const mHost = 'https://m.wmh1234.com/';
const readerHost = 'https://reader.hqread.cc/';
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36';

// 真机屏幕断点：累积运行轨迹并弹到屏幕，看清脚本走到哪一步（仅调试用）
function dbg(tag) {
    try {
        var t = getState('mh1234_dbg') || '';
        t = t ? t + ' > ' + tag : tag;
        setState('mh1234_dbg', t);
        showToast('[1234] ' + t);
    } catch (e) { showToast('[1234] dbg失败:' + e); }
}
function dbgReset() {
    try { setState('mh1234_dbg', ''); } catch (e) {}
}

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
        dbgReset();
        dbg('①取图请求 path=' + path);
        // 新版 token：直接读独立阅读域，一次请求拿 HTML（绕开 /go/ 跳转）
        if (/^\d+_\d+$/.test(path)) {
            // 旧版 comicId_chapId：章节页会 302 到 /go/{token}。宿主若不对图片请求跟随重定向，
            // 会拿到空 body 而不调用 parseImages（表现为一直加载+解析错误）。
            // 这里脚本自己先取一次，把 token 挖出来，直接返回 reader 直链给宿主，
            // 让宿主的正式请求只是一次干净的 200，彻底移走 302 这一跳。
            var parts = path.split('_');
            var chapterUrl = mHost + 'comic/' + parts[0] + '/' + parts[1] + '.html';
            dbg('②-1脚本预取章节页');
            var token = '';
            try {
                var r = fetch(chapterUrl, { headers: pageHeaders() });
                var status = r && r.status;
                var hdrs = (r && r.headers) || {};
                var loc = '';
                for (var k in hdrs) {
                    if (String(k).toLowerCase() === 'location') { loc = String(hdrs[k]); break; }
                }
                dbg('②-2预取 status=' + status + ' location=' + (loc ? '有' : '无'));
                // 情形一：宿主 fetch 未跟随 302，token 在响应头 Location 里
                var m1 = /\/go\/([A-Za-z0-9+/=_-]+)/.exec(loc);
                if (m1) token = m1[1];
                // 情形二：已跟随，落到 /go/ 跳转页，token 在 location.replace 里
                if (!token && r && r.body) {
                    var m2 = /location\.replace\(\s*["']([^"']*\/r\/([A-Za-z0-9+/=_-]+))["']/.exec(r.body);
                    if (m2) token = m2[2];
                }
                dbg('②-3token=' + (token ? token.slice(0, 12) + '…' : '未取得'));
            } catch (e) {
                dbg('②-2预取异常 ' + e);
            }
            if (token) {
                dbg('②-4返回reader直链');
                return { url: readerHost + 'r/' + token, headers: pageHeaders(mHost) };
            }
            // 预取失败：退回原章节页 URL，行为与旧版一致，不引入回归
            dbg('②-4预取失败，退回章节页');
            return { url: chapterUrl, headers: pageHeaders() };
        }
        dbg('②走reader直链');
        return { url: readerHost + 'r/' + path, headers: pageHeaders(mHost) };
    }

    parseImages(html) {
        var list = [];
        var s = String(html || '');
        dbg('③收到HTML ' + s.length + '字');

        function scan(text) {
            var out = [];
            try {
                // 正文图一律用 data-src/data-original；封面在 hidden 的 metadata 里用普通 src —— 只认 data-* 即可排除封面。
                var re = /<img[^>]+(?:data-src|data-original)="([^"]+)"[^>]*>/gi;
                var m;
                while ((m = re.exec(text)) !== null) {
                    var u = m[1];
                    if (!u || /placeholder|logo|icon|cover|avatar/i.test(u)) continue;
                    var f = full(u);
                    if (f && /^https?:/.test(f) && out.indexOf(f) < 0) out.push({ url: f, lazy: false });
                }
            } catch (e) { /* 走下一层兜底 */ }
            return out;
        }

        function extract(doc) {
            var scope = String(doc || '');
            var out = [];
            // 长篇阅读页把整本目录（2500+ 个 a 标签）塞在 </main> 之后，正文图全在 <main> 内。
            // 只扫正文区间，避免旧设备对 310KB 做无用的全页扫描；取不到再退回全页、最后才用 DOM。
            var end = scope.indexOf('</main>');
            if (end > 0) out = scan(scope.substring(0, end));
            dbg('④正文区扫描 ' + out.length + '张');
            if (!out.length) { out = scan(scope); dbg('④全页兜底 ' + out.length + '张'); }
            if (!out.length) {
                try {
                    var body = DOM(doc);
                    var imgs = body.select('.reader-content img, .reader-image, img.lazy');
                    for (var i = 0; i < imgs.length; i++) {
                        var u2 = imgs[i].attr('data-src') || imgs[i].attr('data-original') || imgs[i].src() || '';
                        if (!u2 || u2.indexOf('placeholder') >= 0) continue;
                        var f2 = full(u2);
                        if (f2 && /^https?:/.test(f2) && out.indexOf(f2) < 0) out.push({ url: f2, lazy: false });
                    }
                } catch (e) { /* 安全返回 */ }
                dbg('④DOM兜底 ' + out.length + '张');
            }
            return out;
        }

        // 正文页必有 data-src/data-original，跳转页没有 —— 避免在 310KB 正文页上白跑一遍跳转正则。
        var isJumpPage = s.indexOf('data-src') < 0 && s.indexOf('data-original') < 0;
        dbg('⑤判定 ' + (isJumpPage ? '跳转页' : '正文页'));
        if (isJumpPage) {
            // 旧版章节页：OkHttp 跟随 302 后是 JS 跳转页，提取 reader 地址同步重取一次。
            var jump = /location\.replace\("(https?:\/\/[^"]+)"\)/.exec(s);
            if (jump) {
                dbg('⑥重取reader页');
                try {
                    var r = fetch(jump[1], { headers: pageHeaders(mHost) });
                    dbg('⑦重取状态 ' + (r && r.status) + ' / ' + (r && r.body ? r.body.length : 0) + '字');
                    if (r && r.status === 200 && r.body) {
                        list = extract(r.body);
                        if (list.length) { dbg('⑧完成 ' + list.length + '张'); return list; }
                    }
                } catch (e) { dbg('⑦重取异常 ' + e); }
            } else {
                dbg('⑥未找到跳转地址');
            }
        }
        list = extract(s);
        dbg('⑧完成 ' + list.length + '张');
        return list;
    }
    getCategories() {
        return {
            composite: true,
            format: '{"subject":"{subject}","progress":"{progress}","order":"{order}","page":"{page}"}',
            subject: [
                { title: '全部', value: '' },
                { title: '恋爱', value: '17' },
                { title: '搞笑', value: '13' },
                { title: '日漫', value: '240' },
                { title: '其他', value: '97' },
                { title: '热血', value: '6' },
                { title: '都市', value: '31' },
                { title: '国漫', value: '257' },
                { title: '少女', value: '187' },
                { title: '科幻', value: '8' },
                { title: '魔幻', value: '69' },
                { title: '奇幻', value: '96' },
                { title: '冒险', value: '7' },
                { title: '生活', value: '29' },
                { title: '韩漫', value: '209' },
                { title: '纯爱', value: '77' },
                { title: '少年', value: '204' },
                { title: '校园', value: '11' },
                { title: '耽美', value: '16' },
                { title: '古风', value: '28' },
                { title: '剧情', value: '84' },
                { title: '喜剧', value: '380' },
                { title: '日常', value: '104' },
                { title: '悬疑', value: '18' },
                { title: '玄幻', value: '10' },
                { title: '格斗', value: '94' },
                { title: '穿越', value: '14' },
                { title: '恐怖', value: '19' },
                { title: '武侠', value: '66' },
                { title: '灵异', value: '26' },
                { title: '大女主', value: '172' },
                { title: '百合', value: '27' },
                { title: '推理', value: '112' },
                { title: '战斗', value: '107' },
                { title: '治愈', value: '67' },
                { title: '侦探', value: '80' },
                { title: '竞技', value: '23' },
                { title: '重生', value: '171' },
                { title: '系统', value: '173' },
                { title: '逆袭', value: '126' },
                { title: '短篇', value: '354' },
                { title: '浪漫', value: '100' },
                { title: '职场', value: '73' },
                { title: '动作', value: '21' },
                { title: '魔法', value: '95' },
                { title: '后宫', value: '15' },
                { title: 'ABO', value: '285' },
                { title: '体育', value: '132' },
                { title: '青春', value: '99' },
                { title: '总裁', value: '170' },
                { title: '霸总', value: '9' },
                { title: '复仇', value: '124' },
                { title: '架空', value: '25' },
                { title: '西幻', value: '224' },
                { title: '现代', value: '222' },
                { title: '宫廷', value: '136' },
                { title: '异能', value: '108' },
                { title: '欧风', value: '228' },
                { title: '神鬼', value: '74' },
                { title: '蔷薇', value: '93' },
                { title: '美食', value: '89' },
                { title: '欢乐向', value: '70' },
                { title: '欧美', value: '258' },
                { title: '唯美', value: '65' },
                { title: '四格', value: '83' },
                { title: '女神', value: '226' },
                { title: '励志', value: '24' },
                { title: '故事漫画', value: '60' },
                { title: '战争', value: '20' },
                { title: '脑洞', value: '90' },
                { title: '修真', value: '12' },
                { title: '社会', value: '150' },
                { title: '萌系', value: '85' },
                { title: '高甜', value: '181' },
                { title: '妖怪', value: '177' },
                { title: '年下', value: '387' },
                { title: '修仙', value: '178' },
                { title: '轻小说', value: '79' },
                { title: '末日', value: '175' },
                { title: '怪物', value: '176' },
                { title: '历史', value: '72' },
                { title: '改编', value: '188' },
                { title: '游戏', value: '143' },
                { title: '神仙', value: '174' },
                { title: '神魔', value: '149' },
                { title: '惊悚', value: '117' },
                { title: '娱乐圈', value: '128' },
                { title: '东方', value: '86' },
                { title: '轻松', value: '103' },
                { title: '权谋', value: '137' },
                { title: '宫斗', value: '161' },
                { title: 'SM', value: '384' },
                { title: '同人', value: '22' },
                { title: '多攻', value: '391' },
                { title: '明星', value: '75' },
                { title: '音乐', value: '278' },
                { title: '仙侠', value: '82' },
                { title: '机甲', value: '133' },
                { title: '偶像', value: '201' },
                { title: '虐心', value: '68' },
                { title: '正能量', value: '283' }
            ],
            progress: [
                { title: '全部', value: '' }, { title: '连载', value: '1' }, { title: '完结', value: '2' }
            ],
            order: [
                { title: '最新', value: 'id' }, { title: '热门', value: 'hits' }, { title: '更新', value: 'addtime' }
            ]
        };
    }

    getCategoryRequest(format, page) {
        // 宿主已把 format 模板占位符替换成所选值；组装 /category/tags/{tag}/finish/{s}/order/{o}/page/{p}
        var opts = {};
        try { opts = JSON.parse(format || '{}'); } catch (e) { opts = {}; }
        // 题材"全部"时不能用 /category/tags/0（站点该链接实际返回空列表），
        // 要用 /category 根路径；具体题材才拼 /category/tags/{id}。
        var tag = opts.subject;
        var url = mHost + 'category' + (tag ? '/tags/' + tag : '');
        if (opts.progress) url += '/finish/' + opts.progress;
        if (opts.order && opts.order !== 'id') url += '/order/' + opts.order;
        url += '/page/' + (page > 1 ? page : 1);
        return { url: url, headers: pageHeaders() };
    }

    parseCategory(html, page) {
        var list = [];
        var seen = {};
        try {
            var body = DOM(html);
            var cards = body.select('article.comic-card');
            for (var i = 0; i < cards.length; i++) {
                var href = cards[i].href('a.comic-card__link') || cards[i].href('a') || '';
                var m = /\/comic\/(\d+)\.html/.exec(href);
                if (!m || seen[m[1]]) continue;
                seen[m[1]] = 1;
                list.push({
                    cid: m[1],
                    title: cards[i].text('h3.comic-card__title') || cards[i].text('h3'),
                    cover: full(cards[i].attr('img.comic-card__image', 'data-src') || cards[i].attr('img', 'data-src') || cards[i].src('img'))
                });
            }
        } catch (e) { /* 安全返回 */ }
        return list;
    }

})());
