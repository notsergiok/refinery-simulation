import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validID} from '../site-directory.mjs';
import {profiles} from '../local-profiles.mjs';
import {unlock} from '../project-vault.mjs';
import {unpackCollection} from '../protected-sites.mjs';
import {authentication,readAccounts} from './accounts.mjs';
import {openProjects} from './projects.mjs';

// Sent instead of the application bundle until the server validates a login.
function signIn(){
  const element=id=>document.getElementById(id);
  const form=element('login-form'),button=form.querySelector('button[type=submit]'),error=element('login-error');
  button.disabled=false;
  form.onsubmit=async event=>{
    event.preventDefault();
    if(button.disabled)return;
    button.disabled=true;
    error.textContent='';
    try{
      const body=JSON.stringify({user:element('login-user').value.trim(),password:element('login-password').value});
      const response=await fetch('/api/login',{method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},body,redirect:'error'});
      if(response.ok){form.reset();location.reload();return;}
      error.textContent=response.status===429?'Слишком много попыток. Повторите позже.':
        response.status===401?'Проверьте логин и пароль.':'Не удалось выполнить вход.';
      element('login-password').select();
    }catch{error.textContent='Сервер недоступен. Повторите вход.';}
    finally{button.disabled=false;}
  };
}

function pages(html){
  const base=html.replace('<head>','<head><meta name="refinery-api" content="/api/">')
    .replace(/<p id="login-note">[^<]*<\/p>/,'<p id="login-note">Проекты сохраняются в вашей учётной записи на сервере.</p>');
  const start=base.indexOf('<section id="entry"'),end=base.indexOf('</section>',start);
  if(start<0||end<0||!base.slice(start,end).includes('id="login-form"')||base.indexOf('<script>')<=end)
    throw new Error('Форма входа не найдена. Пересоберите dist/index.html с помощью npm run build.');
  const shell=base.slice(0,end+'</section>'.length)+'<script>('+signIn.toString()+')()</script></body></html>';
  function page(source){
    const script=source.slice(source.indexOf('<script>')+8,source.lastIndexOf('</script>'));
    const hash=createHash('sha256').update(script.replace(/\r\n?/g,'\n')).digest('base64');
    const policy="default-src 'none'; script-src 'sha256-"+hash+"'; style-src 'unsafe-inline'; "+
      "connect-src 'self'; worker-src blob:; child-src blob:; img-src data: blob:; "+
      "frame-ancestors 'none'; form-action 'none'; base-uri 'none'";
    return {body:Buffer.from(source),policy};
  }
  return {login:page(shell),app:page(base)};
}

const messages={
  400:'Некорректные данные.',401:'Необходимо войти.',403:'Недопустимый источник запроса.',
  404:'Адрес не найден.',409:'Площадки больше нет в каталоге.',413:'Слишком большой запрос.',
  415:'Требуется JSON.',429:'Слишком много попыток.',500:'Внутренняя ошибка сервера.'
};
function reply(res,status,data){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  res.end(data??JSON.stringify(status===200?{ok:true}:{error:messages[status]}));
}
async function readBody(req,limit){
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??''))throw 415;
  if(Number(req.headers['content-length'])>limit)throw 413;
  const chunks=[];
  let bytes=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    bytes+=chunk.length;
    if(bytes>limit)throw 413;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
function object(body){
  let value;
  try{value=JSON.parse(body);}catch{throw 400;}
  if(!value||typeof value!=='object'||Array.isArray(value))throw 400;
  return value;
}

async function localCollection(user,password){
  const file=profiles[user]?.collection;
  if(!file)return;
  const session=await unlock(user,password);
  return unpackCollection(session,readFileSync(new URL('../dist/'+file,import.meta.url)));
}

export function createRefineryServer({html,filename,accounts,origin,now=Date.now,loadCollection}){
  const view=pages(html);
  const auth=authentication(accounts,!!origin,now);
  const store=openProjects(filename);
  const collections=new Map();
  // This prefix cannot be a login. Switching the demo to a custom accounts
  // file with the same username must not expose the demo owner's saved edits.
  const ownerOf=user=>collections.has(user)?'@collection/'+user:user;
  async function prepare(user,password){
    if(!loadCollection||collections.has(user))return;
    const rows=await loadCollection(user,password);
    if(!rows?.length)return;
    store.seed('@collection/'+user,rows.map(row=>row.site));
    collections.set(user,new Map(rows.map(row=>[row.site.id,row])));
  }
  async function handle(req,res){
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('X-Frame-Options','DENY');
    const {method,headers}=req,path=req.url.split('?')[0],port=req.socket.localPort;
    // Match Host as well as Origin. No trust in X-Forwarded-Host or client
    // assertions about TLS. A public deployment must pin its HTTPS origin.
    const allowed=origin?[origin]:['http://127.0.0.1:'+port,'http://localhost:'+port];
    const own=allowed.find(site=>new URL(site).host===headers.host);
    if(!own)throw 403;
    const user=auth.user(req);
    if(path==='/'&&method==='GET'){
      const page=user?view.app:view.login;
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':page.policy});
      res.end(page.body);
      return;
    }
    if((method!=='GET'||headers.origin!==undefined)&&headers.origin!==own)throw 403;
    if(headers['sec-fetch-site']==='cross-site')throw 403;
    if(path==='/api/login'&&method==='POST'){
      const input=object(await readBody(req,4096));
      const code=await auth.login(req,res,input);
      if(code!==200)throw code;
      try{await prepare(input.user,input.password);}
      catch{res.removeHeader('Set-Cookie');throw 500;}
      return reply(res,200,JSON.stringify({user:input.user}));
    }
    if(!path.startsWith('/api/'))throw 404;
    if(!user)throw 401;
    if(path==='/api/session'&&method==='GET')return reply(res,200,JSON.stringify({user}));
    if(headers['x-refinery-user']!==user)throw 401;
    if(path==='/api/logout'&&method==='POST'){
      auth.logout(req,res);req.resume();return reply(res,200);
    }
    const owner=ownerOf(user),collection=collections.get(user);
    if(method==='GET'&&path.startsWith('/api/reviews/')){
      const id=path.slice('/api/reviews/'.length);
      const row=collection?.get(id);
      if(!row||!store.has(owner,id))throw 404;
      const detail=await row.detail();
      if(auth.user(req)!==user)throw 401;
      return reply(res,200,JSON.stringify(detail));
    }
    const prefix='/api/projects',id=path.slice(prefix.length+1);
    const directory=path===prefix;
    if(!directory&&(!path.startsWith(prefix+'/')||id.length>128||!validID(id)))throw 404;
    if(method==='GET'){
      if(!directory)return reply(res,200,store.read(owner,id,collection?.get(id)));
      const data=store.list(owner);
      if(collection)data.reviews=data.directory.filter(s=>collection.has(s.id)&&store.has(owner,s.id))
        .map(({id,label})=>({id,label,summary:collection.get(id).summary}));
      return reply(res,200,JSON.stringify(data));
    }
    if(method==='PUT'){
      const body=await readBody(req,directory?256*1024:64*1024*1024);
      if(auth.user(req)!==user)throw 401;
      const code=directory?store.update(owner,object(body).directory):store.save(owner,id,body);
      return reply(res,code);
    }
    if(!directory&&method==='DELETE'){
      store.erase(owner,id);req.resume();return reply(res,200);
    }
    throw 404;
  }
  const server=createServer((req,res)=>{
    handle(req,res).catch(error=>{
      req.resume();
      if(!res.headersSent)reply(res,typeof error==='number'&&messages[error]?error:500);
      else res.end();
    });
  });
  server.on('close',store.close);
  return server;
}

if(import.meta.main){
  const {REFINERY_USERS_FILE,REFINERY_ORIGIN,REFINERY_DATA_DIR,PORT='3000'}=process.env;
  if(REFINERY_ORIGIN&&(!REFINERY_USERS_FILE||!REFINERY_ORIGIN.startsWith('https://')||
     new URL(REFINERY_ORIGIN).origin!==REFINERY_ORIGIN))
    throw new Error('Для внешнего входа задайте REFINERY_ORIGIN в виде https://example.org и собственный REFINERY_USERS_FILE.');
  const data=REFINERY_DATA_DIR||fileURLToPath(new URL('../.data',import.meta.url));
  const accounts=readAccounts(REFINERY_USERS_FILE||new URL('./demo-accounts.json',import.meta.url));
  if(REFINERY_ORIGIN){
    const demo=readAccounts(new URL('./demo-accounts.json',import.meta.url));
    const demoHashes=new Set([...demo.values()].map(entry=>entry.hash.toString('hex')));
    if([...accounts.values()].some(entry=>demoHashes.has(entry.hash.toString('hex'))))
      throw new Error('Демонстрационные пароли разрешены только на локальном сервере.');
  }
  const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
  mkdirSync(data,{recursive:true,mode:0o700});
  const filename=join(data,'projects.sqlite');
  const server=createRefineryServer({html,filename,accounts,origin:REFINERY_ORIGIN,
    loadCollection:REFINERY_USERS_FILE?undefined:localCollection});
  server.listen(Number(PORT),'127.0.0.1',()=>console.log('Фракция · http://127.0.0.1:'+server.address().port+'/'));
}
