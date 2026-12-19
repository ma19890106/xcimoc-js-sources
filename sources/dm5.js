var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// 图片 CDN（*.cdndm5.com）强校验 Referer：必须 m.dm5.com 域，www 域或无 Referer 都 500。
// App 在图片阶段先调 getImagesRequest、再调 getHeader() 兜底（同一引擎），
// 这里记住章节页 URL，让 getHeader() 也返回 m 域，避免兜底时退回 www 域导致图片失败。
var lastImageReferer = 'https://m.dm5.com/';

function desktopHeaders() {
    return { 'User-Agent': UA, Referer: 'https://www.dm5.com/' };
}

function imageHeaders(referer) {
    return { 'User-Agent': UA, 'Referer': referer || 'https://m.dm5.com/' };
}

function normalizeUpdate(update) {
    if (!update) return null;
    var d = new Date();
    if (update.indexOf('今天') >= 0 || update.indexOf('分钟前') >= 0) {
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    } else if (update.indexOf('昨天') >= 0) {
        d.setDate(d.getDate() - 1);
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    } else if (update.indexOf('前天') >= 0) {
        d.setDate(d.getDate() - 2);
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    } else {
        var result = match('\\d+-\\d+-\\d+', update, 0);
        if (!result) {
            var rs = matchArray('(\\d+)月(\\d+)号', update, 1, 2);
            if (rs) {
                result = d.getFullYear() + '-' + rs[0] + '-' + rs[1];
            }
        }
        return result;
    }
}

function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
}

function isFinishText(text) {
    return text !== null && (text.indexOf('完结') >= 0 || text.indexOf('Completed') >= 0 || text.indexOf('完結') >= 0);
}

var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 5,
            title: '动漫屋',
            baseUrl: 'https://m.dm5.com',
            hosts: ['www.dm5.com', 'tel.dm5.com', 'm.dm5.com'],
            cidRegex: '([\\w\\-]+)'
        });
    }

    getSearchRequest(keyword, page) {
        // 注意：body 必须是表单编码字符串（pagerdata.ashx 期望 application/x-www-form-urlencoded）。
        // 若传对象，宿主 buildRequest 会用 optString 序列化成 JSON 文本且 content-type 仍是表单，
        // 服务器解析失败返回空 → parseSearch 的 JSON.parse 报 "Unexpected end of JSON input"。
        return {
            url: 'https://m.dm5.com/pagerdata.ashx',
            method: 'POST',
            body: 't=7&pageindex=' + page + '&title=' + encodeURIComponent(keyword),
            headers: { 'User-Agent': UA, Referer: 'http://m.dm5.com' }
        };
    }

    parseSearch(html, page) {
        var list = [];
        var array;
        try {
            array = JSON.parse(html);
        } catch (e) {
            log('[search] dm5 parseSearch: bad json, htmlLen=' + (html ? html.length : 0)
                + ' head=' + (html ? html.slice(0, 120) : '') + ' err=' + e);
            return list;
        }
        log('[search] dm5 parse htmlLen=' + (html ? html.length : 0) + ' items=' + array.length);
        for (var i = 0; i < array.length; i++) {
            var object = array[i];
            var author = '';
            if (object.Author) {
                for (var j = 0; j < object.Author.length; j++) {
                    author += object.Author[j];
                }
            }
            list.push({
                cid: String(object.Url).split('/')[1],
                title: object.Title,
                cover: object.Pic,
                update: object.LastPartTime,
                author: author
            });
        }
        return list;
    }

    getUrl(cid) {
        return 'https://www.dm5.com/' + cid;
    }

    getInfoRequest(cid) {
        return { url: 'https://www.dm5.com/' + cid, headers: desktopHeaders() };
    }

    parseInfo(html, cid) {
        var body = DOM(html);
        log('[info] dm5 parse htmlLen=' + (html ? html.length : 0));

        // 站点对部分漫画（海贼王等）版权下架：页面提示「已不再提供...在线阅读」且不渲染目录。
        // 注意只能用「不再提供」判断——hisoman/全网搜索是页面常驻的搜漫搜索框，正常页也有。
        var rawHtml = String(html || '');
        if (rawHtml.indexOf('不再提供') >= 0) {
            var banTitle = body.text('div.banner_detail_form > div.info > p.title') || '';
            return {
                title: banTitle,
                cover: body.src('div.banner_detail_form > div.cover > img') || null,
                intro: '【本站已下架，请全网搜索】',
                status: null,
                update: null,
                finish: true,
                author: null,
                tags: []
            };
        }

        var titleInfo = (body.text('div.banner_detail_form > div.info > p.title') || '').split(' ');
        var title = '';
        for (var i = 0; i < titleInfo.length - 1; i++) {
            title += titleInfo[i] + ' ';
        }
        var intro = body.text('div.banner_detail_form > div.info > p.content');
        if (intro) {
            intro = intro.replace(/\[\+展开\]/g, '').replace(/\[-折叠\]/g, '');
        }
        var nodes = body.select('div.banner_detail_form > div.info > p.tip > span.block:nth-child(2) a span');
        var tags = [];
        for (var i = 0; i < nodes.length; i++) {
            var t = (nodes[i].text() || '').trim();
            if (t) tags.push(t);
        }
        return {
            title: title.trim(),
            cover: body.src('div.banner_detail_form > div.cover > img'),
            update: normalizeUpdate(body.text('#tempc > div.detail-list-title > span.s > span')),
            author: body.text('div.banner_detail_form > div.info > p.subtitle > a'),
            tags: tags,
            intro: intro,
            finish: isFinishText(body.text('div.banner_detail_form > div.info > p.tip > span:eq(0)'))
        };
    }

    parseChapter(html) {
        var list = [];
        var body = DOM(html);

        // 分组名：桌面 UA 页面在 #tempc .detail-list-title > a 的 onclick 里，
        // 形如 titleSelect(this,'detail-list-select','detail-list-select-N')，
        // 文字是「连载（980）」「番外（17）」。去掉数字括号后按 ul id 映射。
        var groups = {};
        var tabNodes = body.select('#tempc .detail-list-title > a');
        for (var t = 0; t < tabNodes.length; t++) {
            var on = tabNodes[t].attr('onclick') || '';
            var gm = /'(detail-list-select-\d+)'/.exec(on);
            if (!gm) continue;
            var gname = (tabNodes[t].text() || '').replace(/[（(]\d+[）)]/g, '').trim();
            if (gname) groups[gm[1]] = gname;
        }

        // 站点按钮文案即 DOM 顺序：正序=DOM 升序（旧→新），需组内翻转成倒序（最新在前）。
        var orderText = body.text('a.order');
        var needReverse = orderText && orderText.indexOf('正序') >= 0;

        // 站点改版：章节列表从 #chapterlistload > ul 改为 ul.detail-list-select > li > a.chapteritem。
        // 只在**每组内部**翻转，组间保持 DOM 顺序（连载在前、番外在后），
        // 不能对整体 reverse——那会把组顺序也倒过来。
        var ulNodes = body.select('ul.detail-list-select');
        var newCount = 0;
        for (var u = 0; u < ulNodes.length; u++) {
            var ul = ulNodes[u];
            var group = groups[ul.attr('id') || ''] || '';
            var nodes = ul.select('li > a.chapteritem');
            var arr = [];
            for (var i = 0; i < nodes.length; i++) {
                var node = nodes[i];
                var title = node.text('div.detail-list-2-info > p.detail-list-2-info-title')
                    || split(node.text(), ' ', 0);
                var item = { title: title, path: splitHref(node.href(), 0) };
                if (group) item.group = group;
                arr.push(item);
            }
            if (needReverse) arr.reverse();
            for (var k = 0; k < arr.length; k++) list.push(arr[k]);
            newCount += arr.length;
        }
        if (!newCount) {
            var chapterTypes = body.select('.detail-list-title > a');
            var chapterGroups = body.select('#chapterlistload > ul');
            for (var g = 0; g < chapterGroups.length; g++) {
                var type = chapterTypes[g] ? chapterTypes[g].text() : '';
                var num = chapterTypes[g] ? chapterTypes[g].text('span') : '';
                if (num) type = type.replace(num, '').trim();
                var lis = chapterGroups[g].select('li > a');
                var arr2 = [];
                for (var j = 0; j < lis.length; j++) {
                    arr2.push({
                        title: split(lis[j].text(), ' ', 0),
                        path: splitHref(lis[j].href(), 0),
                        group: type
                    });
                }
                if (needReverse) arr2.reverse();
                for (var k2 = 0; k2 < arr2.length; k2++) list.push(arr2[k2]);
            }
        }
        return list;
    }

    getImagesRequest(cid, path) {
        // 记住章节页 URL 作为 Referer，让 getHeader() 兜底也返回 m 域，
        // 与图片项 headers 保持一致（原来兜底是 www 域，图片 CDN 会 500）。
        var chapterUrl = 'https://m.dm5.com/' + path + '/';
        lastImageReferer = chapterUrl;
        return {
            url: 'https://m.dm5.com/' + path,
            headers: imageHeaders(chapterUrl)
        };
    }

    parseImages(html, chapterJson) {
        var list = [];
        var str = match('eval\\(.*\\)', html, 0);
        if (!str) return list;
        try {
            var result = evalDecryptVar(str, 'newImgs');
            if (!result) result = evalDecrypt(str);
            var array = String(result).split(',');
            // 图片 CDN 强校验 Referer：必须 m.dm5.com 域（www 域或无 Referer 都 500）。
            // key 统一大写 Referer，与请求头/getHeader 一致，避免大小写并存导致歧义。
            var path = (chapterJson && chapterJson.path) || '';
            var referer = 'https://m.dm5.com/' + path + '/';
            for (var i = 0; i < array.length; i++) {
                list.push({
                    url: array[i],
                    lazy: false,
                    headers: imageHeaders(referer)
                });
            }
        } catch (e) {
            // ignore
        }
        return list;
    }

    getLazyRequest(url) {
        return { url: url, headers: { 'User-Agent': UA, Referer: 'https://www.dm5.com' } };
    }

    parseLazy(html, url) {
        var result = evalDecrypt(html);
        if (result) {
            return String(result).split(',')[0];
        }
        return null;
    }

    getCheckRequest(cid) {
        return this.getInfoRequest(cid);
    }

    parseCheck(html) {
        return normalizeUpdate(DOM(html).text('#tempc > div.detail-list-title > span.s > span'));
    }

    getCategoryRequest(format, page) {
        // 对齐原 Java Category.getFormat：把 subject/area/progress/order 间的连续空白折叠为连字符，
        // 并合并多余连字符（{page} 已被宿主替换为页码）
        var url = String(format).replace(/\s+/g, '-').replace(/-{2,}/g, '-');
        log('[category] dm5 req url=' + url);
        return { url: url, headers: desktopHeaders() };
    }

    parseCategory(html, page) {
        var list = [];
        var body = DOM(html);
        var nodes = body.select('ul.mh-list > li > div.mh-item');
        log('[category] dm5 parse htmlLen=' + (html ? html.length : 0) + ' items=' + nodes.length);
        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            var cover = match('\\((.*?)\\)', node.attr('p.mh-cover', 'style'), 1);
            list.push({
                cid: splitHref(node.href('div > h2.title > a'), 0),
                title: node.text('div > h2.title > a'),
                cover: cover,
                author: substring(node.text('p.author'), 3)
            });
        }
        log('[category] dm5 parsed ' + list.length + ' comics');
        return list;
    }

    getHeader() {
        // 图片阶段 getImagesRequest 已把 lastImageReferer 设为 m 域章节页 URL，
        // 让兜底头与图片项/请求头一致；其它阶段仍用 www 域桌面头。
        return imageHeaders(lastImageReferer);
    }

    getCategories() {
        return {
            composite: true,
            format: 'https://www.dm5.com/manhua-list-{subject} {area} {progress} {order}-p{page}',
            subject: [
                { title: '全部', value: '' }, { title: '热血', value: 'tag31' },
                { title: '恋爱', value: 'tag26' }, { title: '校园', value: 'tag1' },
                { title: '百合', value: 'tag3' }, { title: '耽美', value: 'tag27' },
                { title: '冒险', value: 'tag2' }, { title: '后宫', value: 'tag8' },
                { title: '科幻', value: 'tag25' }, { title: '战争', value: 'tag12' },
                { title: '悬疑', value: 'tag17' }, { title: '推理', value: 'tag33' },
                { title: '搞笑', value: 'tag37' }, { title: '奇幻', value: 'tag14' },
                { title: '魔法', value: 'tag15' }, { title: '恐怖', value: 'tag29' },
                { title: '神鬼', value: 'tag20' }, { title: '历史', value: 'tag4' },
                { title: '同人', value: 'tag30' }, { title: '运动', value: 'tag34' },
                { title: '绅士', value: 'tag36' }, { title: '机战', value: 'tag40' }
            ],
            area: [
                { title: '全部', value: '' }, { title: '港台', value: 'area35' },
                { title: '日韩', value: 'area36' }, { title: '内地', value: 'area37' },
                { title: '欧美', value: 'area38' }
            ],
            progress: [
                { title: '全部', value: '' }, { title: '连载', value: 'st1' },
                { title: '完结', value: 'st2' }
            ],
            order: [
                { title: '更新', value: 's2' }, { title: '人气', value: '' },
                { title: '新品上架', value: 's18' }
            ]
        };
    }
})());

// 为特定 URL 构造请求头
function getHeaderForUrl(url) {
    var cid = match('cid=(\\d+)', url, 1);
    return { Referer: 'https://m.dm5.com/m' + (cid ? cid : '') };
}
