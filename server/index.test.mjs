import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import test from 'node:test';
import {createEmptyWorld} from '../engine.mjs';
import {newSite} from '../site-directory.mjs';
import {SAVE_VERSION} from '../saved-world.mjs';
import {readAccounts,verifier} from './accounts.mjs';
import {createRefineryServer} from './index.mjs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8')
  .replace('<script type="module" src="app.mjs"></script>','')
  .replace('</body>','<script>window.loadedApplication=true</script></body>');

async function fixture(t,loadCollection){
  const dir=mkdtempSync(join(tmpdir(),'refinery-auth-'));
  const filename=join(dir,'projects.sqlite'),credentials=join(dir,'users.json');
  const secrets={north:randomBytes(18).toString('hex'),south:randomBytes(18).toString('hex')};
  const users={};
  for(const [name,password] of Object.entries(secrets))users[name]=await verifier(password);
  writeFileSync(credentials,JSON.stringify(users),{mode:0o600});
  const accounts=readAccounts(credentials);
  let server,origin,clock=Date.now();
  async function close(){
    if(!server?.listening)return;
    server.close();await once(server,'close');
  }
  async function restart(loader=loadCollection){
    await close();
    server=createRefineryServer({html,accounts,filename,now:()=>clock,loadCollection:loader});
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    origin='http://127.0.0.1:'+server.address().port;
  }
  await restart();
  t.after(async()=>{await close();rmSync(dir,{recursive:true,force:true});});
  async function request(path,session,method='GET',body,extra={}){
    const headers={'Content-Type':'application/json',Origin:origin,...session,...extra};
    return fetch(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  }
  const signIn=(user,session)=>request('/api/login',session,'POST',{user,password:secrets[user]});
  async function login(user,session){
    const response=await signIn(user,session);
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{user});
    const cookie=response.headers.get('Set-Cookie');
    assert.match(cookie,/HttpOnly; SameSite=Strict; Max-Age=43200/);
    return {Cookie:cookie.split(';')[0],'X-Refinery-User':user};
  }
  return {request,signIn,login,restart,advance:ms=>{clock+=ms;}};
}

test('anonymous requests only see the sign-in form, with host, origin, user, throttle and expiry checks',async t=>{
  const {request,login,advance}=await fixture(t);
  const publicPage=await request('/');
  assert.match(publicPage.headers.get('cache-control'),/no-store/);
  assert.match(publicPage.headers.get('content-security-policy'),/script-src 'sha256-/);
  const shell=await publicPage.text();
  assert.match(shell,/id="login-form"/);
  assert.doesNotMatch(shell,/loadedApplication|id="plant"/);
  for(const path of ['/index.html','/dist/index.html','/.data/projects.sqlite','/server/demo-accounts.json','/app.mjs'])
    assert.equal((await request(path)).status,404,path);
  assert.equal((await request('/api/session')).status,401);
  assert.equal((await request('/api/projects')).status,401);
  assert.equal((await request('/api/login',null,'POST',{}, {Origin:'https://example.invalid'})).status,403);
  assert.equal((await request('/api/login',null,'POST',{}, {'Content-Type':'text/plain'})).status,415);
  assert.equal((await request('/api/login',null,'POST',{user:'a',password:'a'.repeat(5000)})).status,413);
  const session=await login('north');
  const page=await (await request('/',session)).text();
  assert.match(page,/name="refinery-api" content="\/api\/"/);assert.match(page,/loadedApplication/);
  assert.deepEqual(await (await request('/api/session',session)).json(),{user:'north'});
  assert.equal((await request('/api/projects',{Cookie:session.Cookie})).status,401);
  assert.equal((await request('/api/logout',session,'POST',{}, {Origin:'null'})).status,403);
  const changed=await login('south',session);
  assert.equal((await request('/api/session',session)).status,401);
  assert.equal((await request('/api/logout',changed,'POST',{},sessionHeader('north'))).status,401);
  assert.equal((await request('/api/logout',changed,'POST',{})).status,200);
  assert.equal((await request('/api/session',changed)).status,401);
  const expired=await login('north');
  advance(12*3600000);
  assert.equal((await request('/api/session',expired)).status,401);
  for(let i=0;i<9;i++){
    const wrong=await request('/api/login',null,'POST',{user:'south',password:'wrong'});
    assert.equal(wrong.status,i===8?429:401);
  }
  advance(600001);
  await login('south');
});

const sessionHeader=user=>({'X-Refinery-User':user});
test('the same project ID has independent owners, survives a restart and rejects stale writes after deletion',async t=>{
  const {request,login,restart}=await fixture(t);
  const site=newSite('Технологическая схема');
  const root='/api/projects',item=root+'/'+site.id;
  const read=async (path,session)=>{
    const r=await request(path,session);assert.equal(r.status,200);return r.json();
  };
  let a=await login('north'),b=await login('south');
  const siteRecord={version:SAVE_VERSION,scenario:site.scenario,world:createEmptyWorld()};
  const backup={...siteRecord,world:{...siteRecord.world,cash:8000000}};
  for(const session of [a,b]){
    assert.deepEqual(await read(root,session),{directory:null,active:null});
    assert.equal(await read(item,session),null);
    assert.equal((await request(root,session,'PUT',{directory:[site,site]})).status,400);
    assert.equal((await request(root,session,'PUT',{directory:[{...site,id:'invalid'}]})).status,400);
    assert.equal((await request(root,session,'PUT',{directory:[site]})).status,200);
    assert.equal((await request(item,session,'PUT',{...siteRecord,scenario:'unknown'})).status,400);
    assert.equal((await request(item,session,'PUT',{...siteRecord,world:{}})).status,400);
  }
  assert.equal((await request(item,a,'PUT',siteRecord)).status,200);
  assert.equal((await request(item,b,'PUT',siteRecord,sessionHeader('north'))).status,401);
  assert.equal(await read(item,b),null);
  assert.equal((await request(item,b,'PUT',backup)).status,200);
  assert.deepEqual(await read(root,a),{directory:[site],active:site.id});
  await restart();
  assert.equal((await request('/api/session',a)).status,401);
  a=await login('north');b=await login('south');
  assert.deepEqual(await read(item,a),siteRecord);assert.deepEqual(await read(item,b),backup);
  assert.equal((await request(item,a,'GET',undefined,sessionHeader('south'))).status,401);
  assert.equal((await request(item,a,'DELETE',undefined,sessionHeader('south'))).status,401);
  assert.equal((await request(root,a,'PUT',{directory:[newSite('Замена')]})).status,200);
  assert.equal((await request(item,a,'DELETE')).status,200);
  assert.equal(await read(item,a),null);
  assert.equal((await request(item,a,'PUT',siteRecord)).status,409);
  assert.deepEqual(await read(item,b),backup);
});

test('private starter sites, reference data and edits follow only their authenticated demo owner',async t=>{
  const first=newSite('Первая'),second=newSite('Вторая');
  const seed=site=>({version:SAVE_VERSION,scenario:site.scenario,world:createEmptyWorld()});
  const details={audit:{year:2020}};
  let opened=0;
  const {request,login,restart}=await fixture(t,async user=>{
    opened++;
    if(user!=='north')return;
    return [first,second].map(site=>({site,record:()=>seed(site),summary:{unitCount:3},detail:async()=>details}));
  });
  const projects='/api/projects',item=projects+'/'+first.id,review='/api/reviews/'+first.id;
  const read=async (path,s)=>{const r=await request(path,s);assert.equal(r.status,200);return r.json();};
  assert.equal((await request(review)).status,401);
  assert.equal((await request('/api/login',null,'POST',{user:'north',password:'wrong'})).status,401);
  assert.equal(opened,0);
  let a=await login('north');
  const b=await login('south');
  const initial=await read(projects,a);
  assert.deepEqual(initial.directory,[first,second]);
  assert.deepEqual(initial.reviews,[first,second].map(({id,label})=>({id,label,summary:{unitCount:3}})));
  assert.deepEqual(await read(item,a),seed(first));
  assert.deepEqual(await read(review,a),details);
  assert.equal((await request(review,b,'GET',undefined,sessionHeader('north'))).status,401);
  assert.equal((await request(review,b)).status,404);
  assert.equal(await read(item,b),null);
  assert.deepEqual(await read(projects,b),{directory:null,active:null});
  // Even an identical project ID in the other account gives no access.
  assert.equal((await request(projects,b,'PUT',{directory:[first]})).status,200);
  assert.equal((await request(review,b)).status,404);
  assert.equal(await read(item,b),null);
  const edit=seed(first);edit.world.cash=3456789;
  assert.equal((await request(item,a,'PUT',edit)).status,200);
  assert.equal((await request(projects,a,'PUT',{directory:[first]})).status,200);
  assert.equal(await read(projects+'/'+second.id,a),null);
  assert.equal((await request('/api/reviews/'+second.id,a)).status,404);
  await restart(null); // Same database and login but no demo collection provider.
  a=await login('north');
  assert.deepEqual(await read(projects,a),{directory:null,active:null});
  assert.equal(await read(item,a),null);
  assert.equal((await request(review,a)).status,404);
  await restart();
  a=await login('north');
  assert.deepEqual(await read(item,a),edit);
  assert.deepEqual((await read(projects,a)).directory,[first]);
  assert.deepEqual(await read(review,a),details);
  assert.equal((await request(item,a,'DELETE')).status,200);
  assert.equal(await read(item,a),null);
  assert.equal((await request(review,a)).status,404);
  assert.deepEqual((await read(projects,a)).reviews,[]);
  assert.equal((await request('/api/logout',a,'POST',{})).status,200);
  assert.equal((await request(review,a)).status,401);
});

test('a failed private collection load does not issue a session cookie',async t=>{
  const {signIn}=await fixture(t,async()=>{throw Error('Unavailable');});
  const response=await signIn('north');
  assert.equal(response.status,500);
  assert.equal(response.headers.get('Set-Cookie'),null);
});
