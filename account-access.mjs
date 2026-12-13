import {profiles} from './local-profiles.mjs';
import {localVault,orderedVault,serverVault,unlock} from './project-vault.mjs';

const $=id=>document.getElementById(id);
const server=!!document.querySelector('meta[name="refinery-api"]');
const sessionId='fraktsiya.access.'+location.pathname;
async function request(path,method='GET',body,user){
  const headers={'Content-Type':'application/json'};
  if(user)headers['X-Refinery-User']=user;
  const response=await fetch('/api/'+path,{method,body,headers,credentials:'same-origin',cache:'no-store',redirect:'error'});
  if(!response.ok){
    const error=new Error(response.status===401?(path==='login'?'Проверьте логин и пароль.':'Сеанс завершён. Войдите заново.'):
      response.status===429?'Слишком много попыток. Попробуйте позже.':'Сервер не смог выполнить запрос.');
    error.status=response.status;throw error;
  }
  return response.json();
}
function forget(){
  try{sessionStorage.removeItem(sessionId);}catch{}
}
export async function enter(storage,indexed){
  const form=$('login-form'),issue=$('login-error'),button=form.querySelector('button[type=submit]');
  const note=$('login-note');
  if(server)note.textContent='Проекты сохраняются в вашей учётной записи на сервере.';
  function start(access){
    form.reset();
    document.body.classList.remove('locked');
    $('entry').hidden=true;
    $('account-name').textContent=access.user;
    $('profile-name').textContent=access.user;
    $('account').title='Профиль · '+access.user;
    $('profile-mode').textContent=note.textContent;
    return orderedVault(access);
  }
  try{
    if(server){
      const {user}=await request('session');
      return start(await serverVault(user,request));
    }
    const session=JSON.parse(sessionStorage.getItem(sessionId));
    if(session&&!profiles[session.user]?.collection)return start(await localVault(session,storage,indexed));
    if(session)forget();
  }catch(error){
    if(server && error.status!==401)issue.textContent='Сервер недоступен. Повторите вход.';
    if(!server)forget();
  }
  button.disabled=false;
  return new Promise(resolve=>{
    form.onsubmit=async event=>{
      event.preventDefault();
      if(button.disabled)return;
      const name=$('login-user').value.trim(),password=$('login-password').value;
      button.disabled=true;
      issue.textContent='';
      try{
        if(server){
          const {user}=await request('login','POST',JSON.stringify({user:name,password}));
          resolve(start(await serverVault(user,request)));
        }else{
          if(!globalThis.crypto?.subtle)throw new Error('Откройте сборку через HTTPS, localhost или отдельным HTML-файлом.');
          const session=await unlock(name,password);
          if(profiles[name]?.collection)issue.textContent='Открываем зашифрованные площадки…';
          const access=await localVault(session,storage,indexed);
          // In the protected workspace the unlock key lives in this tab's
          // memory only. Reloading or duplicating the tab requires a login.
          if(access.protected){
            forget();
            note.textContent='Изменения сохраняются в этом браузере. После обновления страницы потребуется повторный вход.';
            issue.textContent='';
          }else try{sessionStorage.setItem(sessionId,JSON.stringify(session));}catch{}
          resolve(start(access));
        }
      }catch(error){
        issue.textContent=error.message;
        $('login-password').select();
      }finally{button.disabled=false;}
    };
  });
}

export async function exitProfile(account){
  await account.flush();
  if(server)await request('logout','POST','{}',account.user);
  forget();
  location.reload();
}
