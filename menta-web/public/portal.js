let csrf='',me
const $=s=>document.querySelector(s),message=text=>{$('#message').textContent=text}
async function api(path,method='GET',data){const r=await fetch('/__menta/api/'+path,{method,headers:{'content-type':'application/json','x-menta-csrf':csrf},body:data===undefined?undefined:JSON.stringify(data)});const result=await r.json();if(!r.ok)throw new Error(result.error||'请求失败');return result}
async function refresh(){me=await api('me');csrf=me.csrf;$('#login').hidden=true;$('#workspace').hidden=false;$('#greeting').textContent=me.user.name+'的工作台';$('#state').textContent=me.running?'环境运行中':'环境已停止，进入后会自动启动';$('#enter').disabled=me.user.mustChangePassword;$('#password-panel').open=me.user.mustChangePassword;if(me.user.mustChangePassword)message('首次登录，请先修改密码。')}
async function action(button,fn){button.disabled=true;message('');try{await fn()}catch(e){message(e.message)}finally{button.disabled=false}}
$('#login-form').onsubmit=e=>{e.preventDefault();const f=e.currentTarget;void action(f.querySelector('button'),async()=>{const r=await api('login','POST',Object.fromEntries(new FormData(f)));csrf=r.csrf;f.reset();await refresh()})}
$('#enter').onclick=e=>void action(e.target,async()=>{message('正在准备你的工作环境，首次启动需要一点时间…');const r=await api('start','POST',{});const form=document.createElement('form');form.method='POST';form.action=r.url;const ticket=document.createElement('input');ticket.type='hidden';ticket.name='ticket';ticket.value=r.ticket;form.append(ticket);document.body.append(form);form.submit()})
$('#stop').onclick=e=>void action(e.target,async()=>{await api('stop','POST',{});await refresh();message('环境已停止，任务记录与文件已保留。')})
$('#logout').onclick=e=>void action(e.target,async()=>{await api('logout','POST',{});location.reload()})
$('#password-form').onsubmit=e=>{e.preventDefault();const f=e.currentTarget;void action(f.querySelector('button'),async()=>{await api('password','POST',Object.fromEntries(new FormData(f)));f.reset();await refresh();message('密码已更新。')})}
refresh().catch(()=>{$('#login').hidden=false;$('#workspace').hidden=true})
