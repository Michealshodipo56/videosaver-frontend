import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackendRouter, warmWhenVisible, ORACLE_TIMEOUT_MS, RENDER_TIMEOUT_MS } from '../backend-routing.mjs';
const primary = 'https://videosaver-api.145-241-223-113.nip.io';
const fallback = 'https://videosaver-backend.onrender.com';
const okay = () => ({ok: true, json: async () => ({status: 'ok'})});
function fixture(responses, storage = new Map(), now = Date.now) {
    const calls = [];
    const store = {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)};
    let router = createBackendRouter({
        primary, fallback, storage: store, now,
        timeoutSignal: ms => ms,
        fetchHealth: async (url, options) => {
            calls.push({url, options});
            const result = responses.shift();
            if (result instanceof Error) throw result;
            return result;
        }
    });
    return {router, calls, storage};
}

test('healthy Oracle: no Render request', async () => {
    const {router,calls} = fixture([okay()]);
    assert.equal(await router.select(), primary);
    assert.deepEqual(calls.map(({url})=>url), [primary + '/api/health']);
    assert.equal(calls[0].options.credentials,'omit');
    assert.equal(calls[0].options.signal,ORACLE_TIMEOUT_MS);
});

test('failed Oracle: one Render health request, concurrent user shares selection', async () => {
    const {router,calls} = fixture([new Error('network'),okay()]);
    assert.deepEqual(await Promise.all([router.select(), router.select()]),[fallback,fallback]);
    assert.deepEqual(calls.map(({url})=>url),[primary+'/api/health',fallback+'/api/health']);
    assert.equal(calls[1].options.signal,RENDER_TIMEOUT_MS);
});

test('non-ready health: falls back but does not retry actual media', async () => {
    const {router,calls}=fixture([{ok:true,json:async()=>({status:'degraded'})},okay()]);
    assert.equal(await router.select(),fallback);
    assert.ok(calls.every(c=>c.url.endsWith('/api/health')));
});

test('both offline: reuses rejection, no retries', async () => {
    const {router,calls}=fixture([new Error('offline'),new Error('offline')]);
    await assert.rejects(router.select(), /Refresh/);
    await assert.rejects(router.select(), /Refresh/);
    assert.equal(calls.length,2);
});

test('cached choice deduplicates tabs; after expiration Oracle is primary again', async () => {
    let now=10000;
    const f=fixture([new Error('offline'),okay()],new Map(),()=>now);
    assert.equal(await f.router.select(),fallback);
    const g=fixture([],f.storage,()=>now);
    assert.equal(await g.router.select(),fallback);
    assert.equal(g.calls.length,0);
    now+=11*60_000;
    const h=fixture([okay()],f.storage,()=>now);
    assert.equal(await h.router.select(),primary);
    assert.equal(h.calls.length,1);
});

test('development and previews stay on configured origin (no probes)', async () => {
    let calls=0;
    const router=createBackendRouter({primary:'http://localhost:10000',fetchHealth:async()=>{calls++}});
    assert.equal(await router.select(),'http://localhost:10000');
    assert.equal(calls,0);
});

function visitor({host='videosaver.vercel.app',visible=true,bot=false,framed=false}={}) {
    const win={location:{hostname:host}}; win.top=framed ? {}:win;
    const doc=new EventTarget();doc.visibilityState=visible?'visible':'hidden';
    const browser={userAgent:bot?'Googlebot':'Mozilla/5.0',webdriver:false};
    let calls=0;const router={select:async()=>{calls++}};
    return {win,doc,browser,router,get calls(){return calls}};
}

test('visible genuine page warms once; hidden prerender waits for activation',()=>{
    for (const visible of [true,false]) {
        const f=visitor({visible}); warmWhenVisible(f.router,f.win,f.doc,f.browser);
        assert.equal(f.calls,visible?1:0);
        f.doc.visibilityState='visible';f.doc.dispatchEvent(new Event('visibilitychange'));
        f.doc.dispatchEvent(new Event('visibilitychange'));
        assert.equal(f.calls,1);
    }
});

test('bot, preview and embedded frame never warm',()=>{
    for (const options of [{bot:true},{host:'preview.vercel.app'},{framed:true}]) {
        const f=visitor(options);warmWhenVisible(f.router,f.win,f.doc,f.browser);
        assert.equal(f.calls,0);
    }
});
