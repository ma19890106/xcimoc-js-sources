var SOURCE = installSource(new (class extends MangaSource {
    constructor() {
        super({
            type: 49,
            title: '漫画台',
            baseUrl: 'https://www.kanman.com',
            hosts: ['www.kanman.com', 'm.kanman.com'],
            cidRegex: '(\\d+)',
            // 图片鉴权 URL（auth_key）由页面 JS 生成，静态 HTML 里是过期值，
            // 必须用 WebView 渲染让 JS 刷新出有效 URL 再解析。
            webConfig: {
                images: { useWebParser: true, autoScroll: true }
            }
        });
    }

    getSearchRequest(keyword, page) {
        return {
            url: format('%s/api/getsortlist/?product_id=2&productname=mht&platformname=wap&orderby=click&search_key=%s&page=%d&size=48',
                this.baseUrl, encodeURIComponent(keyword), page)
        };
    }

    parseSearch(html, page) {
        var list = [];
        var data = JSON.parse(html).data.data;
        for (var i = 0; i < data.length; i++) {
            var object = data[i];
            list.push({
                cid: String(object.comic_id),
                title: object.comic_name,
                cover: 'https://image.yqmh.com/mh/' + object.comic_id + '.jpg-300x400.webp',
                // update_time 本身是毫秒（13 位），不能再 *1000；formatTimestamp 会自动识别秒/毫秒
                update: formatTimestamp(object.update_time, true),
                author: object.comic_author
            });
        }
        return list;
    }

    getInfoRequest(cid) {
        return { url: 'https://www.kanman.com/' + cid + '/' };
    }

    parseInfo(html, cid) {
        var body = DOM(html);
        var author = body.text("div.introduce-box[data-index='0'] .username a");
        var index = author.indexOf('|');
        if (index > 0) {
            author = author.substring(0, index - 1);
        }
        var update = (body.text('.hd > span') || '').replace('更新至', '').trim();
        update = update.substring(0, Math.min(10, update.length));
        return {
            title: body.attr('h1.title', 'title'),
            cover: 'https://image.yqmh.com/mh/' + cid + '.jpg-300x400.webp',
            update: update,
            author: author,
            intro: body.text('.introduce .content'),
            finish: false
        };
    }

    parseChapter(html) {
        var list = [];
        var body = DOM(html);
        var nodes = body.select('ol#j_chapter_list > li > a');
        for (var i = 0; i < nodes.length; i++) {
            list.push({
                title: nodes[i].attr('title'),
                path: splitHref(nodes[i].href(), 1)
            });
        }
        list.reverse();
        return list;
    }

    getImagesRequest(cid, path) {
        return { url: format('https://www.kanman.com/%s/%s.html', cid, path) };
    }

    parseImages(html) {
        var list = [];
        // WebView 渲染后：页面 JS 已把图片 src 刷新成带新 auth_key 的有效 URL，
        // 直接从渲染后的 <img> 提取（按 data-page 排序，保证阅读顺序）。
        try {
            var body = DOM(html);
            var nodes = body.select('img[src*="kaimanhua.com"], img[data-src*="kaimanhua.com"]');
            for (var n = 0; n < nodes.length; n++) {
                var src = nodes[n].attr('src') || nodes[n].attr('data-src');
                if (src && src.indexOf('auth_key') >= 0) {
                    list.push({ url: src, lazy: false });
                }
            }
        } catch (e) { /* ignore */ }
        if (list.length) return list;

        // 兜底（非 WebView / 旧页面）：从 chapter_img_list 提取静态 URL
        try {
            // 真实页面 window.comicInfo 是 JS 对象字面量（键未加引号、含 !0 等），
            // JSON.parse 会抛错，故直接提取所需字段；chapter_img_list 本身是合法 JSON 数组。
            var imgUrl = JSON.parse(match('chapter_img_list\\s*:\\s*(\\[[\\s\\S]*?\\])(?:,|\\})', html, 1) || '[]');
            var start = parseInt(match('start_num\\s*:\\s*(\\d+)', html, 1), 10);
            var end = parseInt(match('end_num\\s*:\\s*(\\d+)', html, 1), 10);
            for (var index = start; index <= end; index++) {
                if (imgUrl[index - 1]) list.push({ url: imgUrl[index - 1], lazy: false });
            }
        } catch (e) {
            // ignore
        }
        return list;
    }

    getUrl(cid) {
        return 'https://www.kanman.com/' + cid;
    }

    getCheckRequest(cid) {
        return this.getInfoRequest(cid);
    }

    parseCheck(html) {
        var update = DOM(html).text('span.update');
        return update ? update.substring(0, 10) : '';
    }

    getHeader() {
        return { Referer: 'https://www.kanman.com' };
    }

})());
