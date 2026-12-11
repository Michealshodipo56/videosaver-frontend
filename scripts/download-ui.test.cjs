const { readFileSync } = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = readFileSync(require('node:path').join(__dirname, '../app.js'), 'utf8');

function load(fetch) {
    const elements = new Map();
    const node = (id) => {
        if (!elements.has(id)) elements.set(id, {
            style: {}, classList: { remove() {}, add() {} }, textContent: '',
            addEventListener() {}, remove() {}, querySelector: node, appendChild() {},
            replaceChildren(child) { this.textContent = child.textContent; }
        });
        return elements.get(id);
    };
    const context = vm.createContext({
        document: {
            body: { dataset: {} }, getElementById: node, addEventListener() {},
            querySelector: node, querySelectorAll: () => [], createElement: () => ({style: {}})
        },
        window: { location: { hostname: 'localhost', search: '' }, addEventListener() {} },
        flushTimers: [], URL, URLSearchParams, AbortController, AbortSignal, fetch,
        setTimeout: (fn) => { context.flushTimers.push(fn); return fn; },
        clearTimeout() {},
        console: { error() {} }
    });
    vm.runInContext(source.replace("import('./youtube-browser.js')", 'loadFallbackModule()'), context);
    return { context, node, run: (js) => vm.runInContext(js, context) };
}

test('zero duration is shown as unknown while a valid Instagram MP4 stays available', () => {
    const { node, run } = load();
    run(`currentPlatform = 'instagram'; displayVideo({ duration: '0:00', options: [{ kind: 'video', label: '1080p' }] })`);
    assert.equal(node('videoDuration').textContent, 'Duration: Unknown');
    assert.equal(run('selectedOption.label'), '1080p');
});

test('missing formats hide the download UI and explain why', () => {
    const { node, run } = load();
    assert.equal(run('displayVideo({ options: [] })'), false);
    assert.equal(node('videoDetails').style.display, 'none');
    assert.match(node('resultStatus').textContent, /No downloadable formats/);
});

test('a stalled YouTube fallback ends and releases the main button', async () => {
    const { node, run, context } = load(async () => ({
        ok: false,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ error: 'YouTube blocked this request from the server.' })
    }));
    let fallbackSignal;
    context.loadFallbackModule = async () => ({
        isYouTubeBrowserFallbackEnabled: () => true,
        fetchYouTubeMetadataInBrowser: (_, signal) => {
            fallbackSignal = signal;
            return new Promise(() => {});
        }
    });
    node('urlInput').value = 'https://www.youtube.com/watch?v=YE7VzlLtp-4';
    const response = run('handleFetchMetadata()');
    await new Promise(setImmediate);
    assert.equal(node('downloadBtn').disabled, true);
    context.flushTimers.shift()();
    await response;
    assert.equal(fallbackSignal.aborted, true);
    assert.equal(node('downloadBtn').disabled, false);
    assert.match(node('resultStatus').textContent, /blocked this request/);
});
