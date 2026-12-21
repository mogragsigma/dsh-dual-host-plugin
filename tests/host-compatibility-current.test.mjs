import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import semver from 'semver';
import {evaluatePluginCompatibility} from '@deepseek-ai/dsh-app-boot';
const pkg=JSON.parse(fs.readFileSync(new URL('../bundle/package.json',import.meta.url)));
for(const [version,allowed] of [
 ['0.2.1-rc.4',false],['0.2.1-rc.5',true],['0.2.1-rc.6',true],['0.2.1',true],
 ['0.2.2-alpha.3',false],['0.2.2-rc.1',true],['0.2.2-rc.2',true],['0.2.2',true],
 ['0.2.3-alpha.1',false],['0.2.3',false],['0.3.0-rc.3',false],['0.3.0-rc.4',true],['0.3.0-rc.5',true],
 ['0.3.0',true],['0.3.1-alpha.1',false],['0.3.1',false],['0.4.0',false],['1.0.0',false],
])test(`DSH loader and npm agree: ${version} ${allowed?'allowed':'rejected'}`,()=>{
 assert.equal(evaluatePluginCompatibility(pkg,{},version)===undefined,allowed);
 assert.equal(semver.satisfies(version,pkg.engines.dsh),allowed);
 for(const [name,range] of Object.entries(pkg.peerDependencies)){
  if(name.startsWith('@deepseek-ai/dsh-'))assert.equal(semver.satisfies(version,range),allowed,name);
 }
});
test('pi-ai admits observed host peers but does not admit the next unreviewed minor',()=>{
 const range=pkg.peerDependencies['@earendil-works/pi-ai'];
 for(const version of ['1.3.0','1.4.0','1.5.0','1.10.0','1.10.1'])assert(semver.satisfies(version,range));
 for(const version of ['1.2.9','1.6.0','1.9.0','1.11.0','2.0.0'])assert(!semver.satisfies(version,range));
});
test('compatibility range never changes the reproducible standalone runtime pin',()=>{
 const c=JSON.parse(fs.readFileSync(new URL('../bundle/compatibility.json',import.meta.url)));
 assert.equal(c.hostCompatibilityPolicy.declaredRange,pkg.engines.dsh);
 for(const f of ['runtime-package.json','runtime-im-package.json']){
  const runtime=JSON.parse(fs.readFileSync(new URL('../bundle/'+f,import.meta.url)));
  assert.equal(runtime.dependencies['@deepseek-ai/dsh'],c.hostCompatibilityPolicy.standalonePinnedHost);
 }
});

import {Context} from '@deepseek-ai/cordis';
import {apply} from '../bundle/native-entry.js';
import {nativeEntryUrl} from '../bundle/native-web-entry.js';
import {restrictedToolNames} from '../bundle/managed-endpoint.js';
import {supportsStandaloneNode,NODE_RELEASE} from '../bundle/onboarding-node.js';

test('one claim per Cordis root; a duplicate cannot release it',async()=>{
 const clean=[],root={},ctx={inject(){},effect:f=>clean.push(f())};
 if(Context.root){
  ctx[Context.root]=root;
  Object.defineProperty(ctx,'root',{get(){throw Error('must not read old root');}});
 }else ctx.root=root;
 await apply(ctx);
 await assert.rejects(apply(ctx),/DUPLICATE_NATIVE_ENTRY/);
 clean[0]();await apply(ctx);clean[0]();
 await assert.rejects(apply(ctx),/DUPLICATE_NATIVE_ENTRY/);
 clean.at(-1)();
});
const origin='http://127.0.0.1:19901',server={host:'127.0.0.1',protocol:'http:',getOrigin:()=>origin};
const make=(emit,connection={})=>({get:n=>n==='webServer'?server:connection,emit});
test('cloud entry uses public event on the scoped server, or the legacy method, never caches',()=>{
 let calls=0;
 const ctx=make((scope,key,base,rows)=>{
  assert.equal(scope,server);assert.equal(key,'webserver/entry-url');assert.equal(base,origin);
  rows.push({open:false,url:'ignored'},{open:true,url:base+'/?token=case'+ ++calls});
 });
 assert.equal(nativeEntryUrl(ctx),origin+'/?token=case1');
 assert.equal(nativeEntryUrl(ctx),origin+'/?token=case2');
 assert.equal(nativeEntryUrl(make(()=>assert.fail(),{authenticatedUrl:o=>o+'/?token=legacy'})),origin+'/?token=legacy');
});
test('missing, ambiguous, non-local and malformed entries fail closed without echoing credentials',()=>{
 const row=url=>({open:true,url}),valid=row(origin+'/?token=SECRET');
 for(const rows of [[],[valid,valid],[{...valid,open:false}],...['','/','/?token=','/?token=SECRET&token=B','/?token=SECRET&x','/?token=SECRET#y','/nested?token=SECRET'].map(s=>[row(origin+s)]),[row('http://127.0.0.1:2/?token=SECRET')],[row('https://example.invalid/?token=SECRET')]]){
  assert.throws(()=>nativeEntryUrl(make((_s,_k,_b,e)=>e.push(...rows))),{message:'WORKBENCH_CLOUD_UNAVAILABLE'});
 }
 assert.throws(()=>nativeEntryUrl(make(()=>{throw Error('SECRET');})),{message:'WORKBENCH_CLOUD_UNAVAILABLE'});
 assert.throws(()=>nativeEntryUrl(make(null,{authenticatedUrl:()=>origin+'/'})),{message:'WORKBENCH_CLOUD_UNAVAILABLE'});
});
test('restricted tools stay scoped and filtered with all three registry APIs; missing API rejects',()=>{
 const agent={},list=a=>{assert.equal(a,agent);return ['read','bash','task_execute'].map(name=>({name}));};
 for(const tools of [{schemas:list},{definitions:list},{getAll:list,definitions:()=>assert.fail()}]){
  assert.deepEqual(restrictedToolNames(tools,agent,'local'),['read']);
  assert.deepEqual(restrictedToolNames(tools,agent,'cloud'),['read','bash']);
 }
 assert.throws(()=>restrictedToolNames({getAll:()=>null,schemas:list},agent,'local'),/TASK_TOOL_REGISTRY_UNAVAILABLE/);
 assert.throws(()=>restrictedToolNames({},agent,'local'),/TASK_TOOL_REGISTRY_UNAVAILABLE/);
});
test('new standalone node matches the pinned DSH engine, bootstrap release and checksums',()=>{
 const lock=JSON.parse(fs.readFileSync(new URL('../bundle/runtime-lock.json',import.meta.url)));
 const range=lock.packages['node_modules/@deepseek-ai/dsh'].engines.node;
 assert(semver.satisfies(NODE_RELEASE.version,range));
 for(const v of ['22.23.4','24.22.2','24.22.3','24.23.0','25.2.0','26.13.0','26.13.1','26.14.0','27.0.0','24.22.3-rc.1'])
  assert.equal(supportsStandaloneNode(v),semver.satisfies(v,range),v);
 const source=fs.readFileSync(new URL('../bundle/onboarding-node-bootstrap.py',import.meta.url),'utf8');
 for(const value of [NODE_RELEASE.version,...Object.values(NODE_RELEASE.hashes)])assert(source.includes(value));
});
