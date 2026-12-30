#!/usr/bin/env node
/**
 * 健壮性检查（仅报告，不阻断）：
 *   向各源的 parseSearch / parseInfo / parseChapter / parseImages / parseCategory
 *   喂入空串、畸形 HTML、错误 JSON 等输入，模拟真机 DOM 找不到节点时返回 null 的情形，
 *   收集 SDK __runChecked 捕获的「执行异常」与直接抛出的错误。
 *
 * 用途：提前暴露类似「body.text() 返回 null 后直接 .indexOf()」这类隐蔽解析崩溃
 *       （包子漫画 1.1.8 即属此类，缺失 <em> 节点导致详情页报解析错误）。
 *
 * 注意：畸形输入下报错不等于真机必然故障（很多源依赖真实 DOM/JSON 结构），
 *       本脚本只产出排查线索，不作为提交门禁；是否修复需结合真机 logcat 判断。
 * 用法: node scripts/check_robustness.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const index = JSON.parse(readFileSync(join(ROOT, 'index.json'), 'utf8'));
const SDK_PATH = join(ROOT, 'source_sdk.js');
const SDK = existsSync(SDK_PATH) ? readFileSync(SDK_PATH, 'utf8') : '';

// 畸形输入：覆盖空响应、错误页、CF 挑战页、结构缺失的 JSON
const INPUTS = [
    '',
    '<html><body></body></html>',
    '<html><body>Just a moment...</body></html>',
    '{"data":null}',
    '[]',
    '{"results":{"list":null}}',
];

const CALLS = [
    ['parseSearch', h => [h, 1]],
    ['parseInfo', h => [h, 'testcid']],
    ['parseChapter', h => [h, '{}']],
    ['parseImages', h => [h, { cid: 'testcid', path: 'testpath' }]],
    ['parseCategory', h => [h, 1]],
];

function runOnce(script, name, method, args) {
    const logs = [];
    const sandbox = {
        console,
        hostCall: (m, argsJson) => {
            let a = {};
            try { a = JSON.parse(argsJson || '{}'); } catch { }
            if (m === 'log') {
                logs.push(String(a.data == null ? '' : a.data));
                return 'null';
            }
            if (m === 'dom') {
                // 与真机一致：创建成功，但不存在的节点 select→[]、text/attr/href/src→null
                if (a.op === 'create') return JSON.stringify({ id: 1 });
                if (a.op === 'select') return JSON.stringify([]);
                return 'null';
            }
            return 'null'; // state / setting / login
        },
        fetch: () => { throw new Error('robustness fetch stub'); },
    };
    const ctx = vm.createContext(sandbox);
    vm.runInContext(SDK + '\n' + script, ctx, { filename: name });
    const fn = ctx[method];
    if (typeof fn !== 'function') return logs;
    try {
        fn.apply(null, args);
    } catch (e) {
        logs.push('THROW: ' + (e && e.message ? e.message : e));
    }
    return logs;
}

let loadFail = 0;
let hitSources = 0;
const messageCount = new Map();

console.log('健壮性检查（仅报告，不阻断；畸形输入报错需结合真机判断是否误报）\n');

for (const entry of index.sources) {
    const file = join(ROOT, entry.url);
    const name = entry.url.split('/').pop();
    const script = readFileSync(file, 'utf8');
    const findings = new Set();

    // 先确认脚本可加载（加载失败属于真错误，须阻断）
    try {
        const probe = vm.createContext({ console, hostCall: () => 'null', fetch: () => { throw new Error('stub'); } });
        vm.runInContext(SDK + '\n' + script, probe, { filename: name });
    } catch (e) {
        console.log(`❌ ${entry.title} (${name}): 加载失败 ${e.message}`);
        loadFail++;
        continue;
    }

    for (const [method, mk] of CALLS) {
        for (const h of INPUTS) {
            let logs;
            try {
                logs = runOnce(script, name, method, mk(h));
            } catch (e) {
                findings.add(`${method} ← 加载/执行失败: ${e.message}`);
                continue;
            }
            for (const l of logs) {
                const m = String(l).match(/\[schema:([^\]]+)\] 执行异常: (.*)/);
                const item = m ? `${m[1]} ← ${m[2]}` : (String(l).startsWith('THROW: ') ? `${method} ← ${l}` : null);
                if (!item) continue;
                findings.add(item);
                const key = item.split(' ← ')[1];
                messageCount.set(key, (messageCount.get(key) || 0) + 1);
            }
        }
    }

    if (findings.size) {
        hitSources++;
        console.log(`⚠️ ${entry.title} (${name}): ${findings.size} 类异常`);
        for (const f of findings) console.log('   - ' + f);
    }
}

console.log(`\n汇总: ${index.sources.length} 个源中 ${hitSources} 个在畸形输入下触发异常（非失败项）`);
if (messageCount.size) {
    console.log('常见异常TOP:');
    for (const [msg, n] of [...messageCount].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
        console.log(`   ${n} 次  ${msg}`);
    }
}
console.log(`加载失败: ${loadFail}`);
process.exit(loadFail === 0 ? 0 : 1);
