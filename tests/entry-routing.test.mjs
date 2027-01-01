import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('homepage entry routes one mock metadata and download to selected Render backend', async () => {
    const calls=[];
    function element() {
        return {style:{},classList:{add(){},remove(){},toggle(){}},value:'',textContent:'',innerHTML:'',
            addEventListener(type,handler){this[type]=handler},appendChild(){},before(){},replaceChildren(){},focus(){},setAttribute(){},remove(){},click(){}};
    }
    const elements=new Map();
    const doc=new EventTarget();
    Object.assign(doc,{visibilityState:'visible',prerendering:false,
        body:Object.assign(element(),{dataset:{
            backendUrl:'https://videosaver-api.145-241-223-113.nip.io',
            fallbackBackendUrl:'https://videosaver-backend.onrender.com',
            youtubeFallbackApis:'true'}}),
        getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id)},
        querySelector(id){return this.getElementById(id)},
        querySelectorAll(){return []},createElement(){return element()}
    });
    const win=new EventTarget();
    Object.assign(win,{location:{hostname:'videosaver.vercel.app',search:''},localStorage:{getItem(){return null},setItem(){}},matchMedia:()=>({matches:false})});
    win.top=win;
    const context=vm.createContext({document:doc,window:win,navigator:{userAgent:'Mozilla/5.0',webdriver:false},URL,URLSearchParams,AbortSignal,AbortController,console,setTimeout:()=>0,
        fetch:async(url,options)=>{
            calls.push({url,options});
            if(url.includes('nip.io'))throw Error('mock Oracle unreachable');
            if(url.endsWith('/api/health'))return {ok:true,json:async()=>({status:'ok'})};
            if(url.includes('/metadata?'))return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({title:'Synthetic test only',platform:'Instagram',thumbnail:'',options:[{kind:'video',label:'360p',format_id:'fake',ext:'mp4',height:360,filesize:1}]})};
            if(url.includes('/download?'))return {ok:true,blob:async()=>new Blob(['synthetic test'])};
            throw Error('Unexpected request: '+url);
        }});
    const source=await readFile(new URL('../app.js',import.meta.url),'utf8');
    const routerSource=await readFile(new URL('../backend-routing.mjs',import.meta.url),'utf8');
    const entryModule=new vm.SourceTextModule(source,{context});
    await entryModule.link(async()=>new vm.SourceTextModule(routerSource,{context}));
    await entryModule.evaluate();
    doc.getElementById('urlInput').value='https://www.instagram.com/p/SYNTHETIC_TEST/';
    await doc.getElementById('downloadBtn').click();
    await doc.getElementById('mainDownloadBtn').onclick();
    assert.deepEqual(calls.map(c=>new URL(c.url).pathname),['/api/health','/api/health','/api/instagram/metadata','/api/instagram/download']);
    assert.equal(new URL(calls[2].url).hostname,'videosaver-backend.onrender.com');
    assert.equal(new URL(calls[3].url).hostname,'videosaver-backend.onrender.com');
});
