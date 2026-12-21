const baseUrl = 'https://www.yymanhua.com';
const desktopUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36 Edg/156.0.0.0';

// 真机屏幕断点：累积运行轨迹并弹到屏幕，看清脚本走到哪一步（仅调试用）
function dbg(tag) {
    try {
        var t = getState('yymh_dbg') || '';
        t = t ? t + ' > ' + tag : tag;
        setState('yymh_dbg', t);
        showToast('[YY] ' + t);
    } catch (e) { showToast('[YY] dbg失败:' + e); }
}
function dbgReset() {
    try { setState('yymh_dbg', ''); } catch (e) {}
}

function getHeaders(referer) {
    return {
        'User-Agent': desktopUserAgent,
        Referer: referer || baseUrl + '/'
    };
}

function isFinishText(text) {
    return text !== null && (text.indexOf('完结') >= 0 || text.indexOf('Completed') >= 0 || text.indexOf('完結') >= 0);
}

// 解包 chapterimage.ashx 的 eval 包，取出首个 http 图片 URL；失败返回 null。
// 用带 try-catch 的 evalDecryptVar，避免异常响应（CF 页/错误 HTML）导致整页崩溃。
function unpackLazyImage(html) {
    var result;
    try {
        result = evalDecryptVar(String(html || ''), '');
    } catch (e) {
        return null;
    }
    if (!result) return null;
    var imageUrl = String(result).split(',')[0].trim();
    return imageUrl.indexOf('http') === 0 ? imageUrl : null;
}

var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 111,
            title: 'YY漫画',
            baseUrl: 'https://www.yymanhua.com',
            hosts: ['yymanhua.com'],
            cidRegex: '(\\w.+)'
        });
    }

    // 每次创建解析器时弹一条，确认脚本确实被 App 加载（仅调试用）
    initWhenParserCreate() {
        showToast('[YY] 脚本已加载 v1.0.16');
        return null;
    }

    getUrl(cid) {
        return baseUrl + '/' + cid + '/';
    }

    getSearchRequest(keyword, page) {
        return {
            url: baseUrl + '/search?title=' + encodeURIComponent(keyword) + '&page=' + page,
            headers: getHeaders()
        };
    }

    parseSearch(html, page) {
        dbgReset();
        dbg('ⓐparseSearch 入口 html=' + String(html || '').length);
        var list = [];
        var nodes = DOM(html).select('ul.mh-list > li');
        dbg('ⓑ搜索节点=' + nodes.length);
        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            list.push({
                cid: (node.href('a') || '').replace(/\//g, ''),
                title: node.text('h2.title'),
                cover: node.src('img.mh-cover'),
                update: null,
                author: null
            });
        }
        dbg('ⓒ搜索结果=' + list.length);
        return list;
    }

    getCategories() {
        // 站点分类 URL：/manga-list-{题材}-{状态}-{排序}-p{页}/
        // 宿主只认 6 个固定占位符，这里用 subject=题材、progress=状态、order=排序。
        // 站点无「地区」维度，所以只有三项（比动漫屋少一项）。
        // allValue='0' 对三个维度通用：题材全部=0、状态全部=0、人氣排序=0。
        return {
            composite: true,
            pageSize: 12,
            format: baseUrl + '/manga-list-{subject}-{progress}-{order}-p{page}/',
            allValue: '0',
            subject: [
                { title: '全部', value: '0' },
                { title: '熱血', value: '31' },
                { title: '戀愛', value: '26' },
                { title: '校園', value: '1' },
                { title: '冒險', value: '2' },
                { title: '科幻', value: '25' },
                { title: '生活', value: '11' },
                { title: '懸疑', value: '17' },
                { title: '魔法', value: '15' },
                { title: '運動', value: '34' }
            ],
            progress: [
                { title: '全部', value: '0' },
                { title: '連載中', value: '1' },
                { title: '完結', value: '2' }
            ],
            order: [
                { title: '人氣', value: '0' },
                { title: '更新時間', value: '2' }
            ]
        };
    }

    getCategoryRequest(format, page) {
        // format 现在是完整 URL；保留相对路径兜底，兼容旧版宿主缓存的 format
        var f = String(format || '');
        var url = f.indexOf('http') === 0 ? f : baseUrl + '/' + f.replace(/^\//, '');
        return { url: url, headers: getHeaders() };
    }

    parseCategory(html, page) {
        var list = [];
        var body = DOM(html);
        var nodes = body.select('ul.mh-list > li');
        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            var href = node.href('h2.title > a') || node.href('a') || '';
            var cid = href.replace(/\//g, '');
            if (!cid) continue;
            list.push({
                cid: cid,
                title: node.text('h2.title'),
                cover: node.src('img.mh-cover'),
                update: node.text('p.chapter > a'),
                author: null
            });
        }
        return list;
    }

    getInfoRequest(cid) {
        return { url: this.getUrl(cid), headers: getHeaders() };
    }

    parseInfo(html, cid) {
        dbgReset();
        dbg('ⓐparseInfo 入口 cid=' + cid + ' html=' + String(html || '').length);
        var body = DOM(html);
        var authorNodes = body.select('p.detail-info-tip > span:nth-child(1) > a');
        var authors = [];
        for (var i = 0; i < authorNodes.length; i++) {
            authors.push(authorNodes[i].text());
        }
        var title = body.text('p.detail-info-title');
        dbg('ⓑ详情标题=' + (title || '空') + ' 作者节点=' + authorNodes.length);
        return {
            title: title,
            cover: body.src('img.detail-info-cover'),
            update: match('\\d+-\\d+-\\d+', body.text('div.detail-list-form-title'), 0),
            author: authors.join(','),
            intro: body.text('p.detail-info-content'),
            finish: isFinishText(html)
        };
    }

    parseChapter(html, comicJson) {
        dbgReset();
        dbg('①parseChapter 入口 html=' + String(html || '').length);
        var nodes = DOM(html).select('#chapterlistload > a');
        dbg('②章节节点=' + nodes.length);
        if (!nodes.length) return null;
        var list = [];
        for (var i = 0; i < nodes.length; i++) {
            list.push({
                title: nodes[i].text().replace(/\s+/g, ' '),
                path: (nodes[i].href() || '').replace(/\//g, '')
            });
        }
        dbg('③返回章节=' + list.length + ' 首=' + (list[0] ? list[0].path : '无'));
        return list;
    }

    getImagesRequest(cid, path) {
        return { url: baseUrl + '/' + path, headers: getHeaders() };
    }

    parseImages(html) {
        dbgReset();
        dbg('①parseImages 入口 html=' + String(html || '').length);
        var list = [];
        var cid = match('var YYMANHUA_CID\\s*=\\s*(\\d+);', html, 1);
        var mid = match('var YYMANHUA_MID\\s*=\\s*(\\d+);', html, 1);
        var dt = match('var YYMANHUA_VIEWSIGN_DT\\s*=\\s*"(.*?)";', html, 1);
        var sign = match('var YYMANHUA_VIEWSIGN\\s*=\\s*"(.*?)";', html, 1);
        var imgCount = parseInt(match('var YYMANHUA_IMAGE_COUNT\\s*=\\s*(\\d+);', html, 1), 10);
        dbg('②cid=' + cid + ' mid=' + mid + ' sign=' + (sign ? '有' : '无') + ' 图数=' + imgCount);
        for (var i = 1; i <= imgCount; i++) {
            var url = baseUrl + '/m' + cid + '/chapterimage.ashx?cid=' + cid + '&page=' + i +
                '&key=&_cid=' + cid + '&_mid=' + mid + '&_dt=' + dt + '&_sign=' + sign;
            list.push({
                url: url,
                lazy: true,
                headers: getHeaders()
            });
        }
        dbg('③返回图片=' + list.length);
        return list;
    }

    getLazyRequest(url) {
        return { url: url, headers: getHeaders(baseUrl) };
    }

    getHeader() {
        return getHeaders();
    }

    parseLazy(html, url) {
        // 章节图片接口偶发返回异常内容（CF 挑战页/错误 HTML/半截响应），
        // 直接 eval 会抛异常导致 App 报「解析错误」。
        // 策略：先解包；失败则用同步 fetch 重取一次 chapterimage.ashx（脚本自恢复，
        // 无需用户手动刷新）；重试仍失败才返回 null（App 显示无图，不崩整页）。
        dbg('④parseLazy 入口 html=' + String(html || '').length);
        var imageUrl = unpackLazyImage(html);
        if (imageUrl) {
            dbg('⑤一次解包成功');
            return imageUrl;
        }
        dbg('⑤一次解包失败，准备重试');

        // 首次解包失败，自动重试一次
        if (url && String(url).indexOf('http') === 0) {
            try {
                var retry = fetch(url, { headers: getHeaders(baseUrl) });
                dbg('⑥重试 status=' + (retry && retry.status) + ' body=' + (retry && retry.body ? retry.body.length : 0));
                if (retry && retry.status === 200 && retry.body) {
                    imageUrl = unpackLazyImage(retry.body);
                    if (imageUrl) {
                        dbg('⑦重试解包成功');
                        log('[lazy] YY漫画: 首次解包失败，自动重试成功');
                        return imageUrl;
                    }
                }
            } catch (e) {
                dbg('⑥重试异常 ' + String(e.message || e).slice(0, 40));
                log('[lazy] YY漫画: 自动重试异常 ' + String(e.message || e).slice(0, 50));
            }
        }
        dbg('⑦最终失败，返回null');
        log('[lazy] YY漫画: 解包失败且重试无效 path=' + String(url || '').slice(0, 80));
        return null;
    }
})());
