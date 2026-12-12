import {randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {readFileSync,renameSync,writeFileSync} from 'node:fs';

const derive=promisify(scrypt);
const parameters={N:65536,r:8,p:2,maxmem:96*1024*1024};
const namePattern=/^[a-zA-Z0-9._-]{1,64}$/;

export async function verifier(password){
  const salt=randomBytes(16);
  const hash=await derive(password,salt,32,parameters);
  return {salt:salt.toString('hex'),hash:hash.toString('hex')};
}

export function readAccounts(path){
  const rows=JSON.parse(readFileSync(path,'utf8'));
  const records=new Map();
  for(const [user,entry] of Object.entries(rows)){
    if(!namePattern.test(user)||!/^[0-9a-f]{32}$/.test(entry.salt)||!/^[0-9a-f]{64}$/.test(entry.hash))
      throw new Error('Проверьте формат файла учётных записей.');
    records.set(user,{salt:Buffer.from(entry.salt,'hex'),hash:Buffer.from(entry.hash,'hex')});
  }
  if(!records.size)throw new Error('В файле нет учётных записей.');
  return records;
}

export function authentication(accounts,secure,now){
  const sessions=new Map(),attempts=new Map();
  const name=secure?'__Host-refinery':'refinery-local';
  const age=12*3600;
  const cookie=(id,ttl)=>name+'='+id+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+ttl+(secure?'; Secure':'');
  let pending=0;
  function ticket(req){
    return (req.headers.cookie??'').split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='))?.slice(name.length+1);
  }
  function user(req){
    const session=sessions.get(ticket(req));
    return session && now()<session.expires?session.user:null;
  }
  function logout(req,res){
    sessions.delete(ticket(req));
    res.setHeader('Set-Cookie',cookie('',0));
  }
  async function login(req,res,credentials){
    const {user,password}=credentials;
    if(typeof user!=='string'||typeof password!=='string'||!namePattern.test(user)||!password||password.length>256)return 401;
    // No forwarding headers are trusted. Limit failed tries for each account
    // and the whole endpoint, including attempts concurrently being checked.
    const time=now();
    for(const [id,row] of sessions)if(row.expires<=time)sessions.delete(id);
    for(const [id,row] of attempts)if(row.until<=time)attempts.delete(id);
    function bucket(key){
      if(!attempts.has(key))attempts.set(key,{count:0,until:time+600_000});
      return attempts.get(key);
    }
    const total=bucket('*');
    if(pending>=2||total.count>=40)return 429;
    const perUser=bucket(user);
    if(perUser.count>=8)return 429;
    total.count++;perUser.count++;pending++;
    try{
      const row=accounts.get(user);
      // Unknown accounts use the same work factor and a constant-time comparison.
      const {salt,hash}=row??accounts.values().next().value;
      const actual=await derive(password,salt,hash.length,parameters);
      if(!timingSafeEqual(actual,hash)||!row)return 401;
      total.count--;perUser.count--;
      sessions.delete(ticket(req));
      const id=randomBytes(32).toString('hex');
      sessions.set(id,{user,expires:now()+age*1000});
      res.setHeader('Set-Cookie',cookie(id,age));
      return 200;
    }finally{pending--;}
  }
  return {login,user,logout};
}

// Read from a pipe, never place the password in argv or the shell history.
if(import.meta.main){
  const [, ,file,user]=process.argv;
  if(!file||!user||!namePattern.test(user)||process.stdin.isTTY)
    throw new Error('Используйте node server/accounts.mjs ФАЙЛ ЛОГИН и передайте пароль через stdin.');
  const password=readFileSync(0,'utf8').replace(/\r?\n$/,'');
  if(password.length<16||password.length>256||/[\r\n]/.test(password))
    throw new Error('Нужна одна строка длиной от 16 до 256 символов.');
  let rows={};
  try{rows=JSON.parse(readFileSync(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
  const next={...rows,[user]:await verifier(password)};
  const temporary=file+'.'+randomBytes(8).toString('hex');
  writeFileSync(temporary,JSON.stringify(next,null,2)+'\n',{flag:'wx',mode:0o600});
  readAccounts(temporary);
  renameSync(temporary,file);
}
