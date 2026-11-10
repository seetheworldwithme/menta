/* Menta's path carrier adapter. Security remains in gateway authorization/CSP. */
(()=>{
 'use strict'
 const prefix=/^\/u\/[a-f0-9]{32}\//.exec(location.pathname)?.[0]
 if(!prefix)throw new Error('Menta runtime path missing')
 const originalFetch=window.fetch.bind(window),OriginalXHR=window.XMLHttpRequest
 function mapped(value){const url=new URL(String(value),location.href);if(url.host===location.host&&[location.protocol,location.protocol.replace('http','ws')].includes(url.protocol)&&!url.pathname.startsWith('/u/'))url.pathname=prefix+url.pathname.slice(1);return url.href}
 // Keep UI preferences/drafts out of the origin-wide storage shared by IP paths.
 // Authoritative tasks and files already live in this user's DSH volume.
 let saved={}
 try{const read=new OriginalXHR();read.open('GET',prefix+'api/menta-web-storage',false);read.send();if(read.status===200)saved=JSON.parse(read.responseText)}catch{}
 const pending=new Map(),values=new Map(Object.entries(saved).filter(([,v])=>typeof v==='string'));let timer
 function flush(){if(!pending.size)return;const updates=[...pending];pending.clear();void originalFetch(prefix+'api/menta-web-storage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({updates}),keepalive:true}).catch(()=>{for(const [k,v]of updates)if(!pending.has(k))pending.set(k,v)})}
 function changed(k,v){pending.set(k,v);clearTimeout(timer);timer=setTimeout(flush,150)}
 const storage={get length(){return values.size},key:i=>[...values.keys()][i]??null,getItem:k=>values.get(String(k))??null,setItem(k,v){k=String(k);v=String(v);values.set(k,v);changed(k,v)},removeItem(k){k=String(k);values.delete(k);changed(k,null)},clear(){for(const k of values.keys())changed(k,null);values.clear()}}
 const proxy=new Proxy(storage,{get:(t,p)=>typeof p==='string'&&!(p in t)?values.get(p):Reflect.get(t,p),set:(_t,p,v)=>{storage.setItem(p,v);return true},deleteProperty:(_t,p)=>{storage.removeItem(p);return true}})
 Object.defineProperty(window,'localStorage',{value:proxy,configurable:false});Object.defineProperty(window,'sessionStorage',{value:proxy,configurable:false})
 window.addEventListener('pagehide',flush)
 window.fetch=(input,init)=>originalFetch(input instanceof Request?new Request(mapped(input.url),input):mapped(input),init)
 const open=OriginalXHR.prototype.open;OriginalXHR.prototype.open=function(method,url,...rest){return open.call(this,method,mapped(url),...rest)}
 for(const key of ['WebSocket','EventSource','Worker','SharedWorker']){const Native=window[key];if(Native)window[key]=class extends Native{constructor(url,options){super(mapped(url),options)}}}
 if(window.BroadcastChannel){const Native=window.BroadcastChannel;window.BroadcastChannel=class extends Native{constructor(name){super(prefix+name)}}}
 const set=Element.prototype.setAttribute
 Element.prototype.setAttribute=function(name,value){if(['src','href','action','poster'].includes(name.toLowerCase())&&String(value).startsWith('/')&&!String(value).startsWith('//')&&value!=='/')value=mapped(value);return set.call(this,name,value)}
 for(const [Type,property]of [[HTMLScriptElement,'src'],[HTMLLinkElement,'href'],[HTMLImageElement,'src'],[HTMLIFrameElement,'src'],[HTMLSourceElement,'src'],[HTMLVideoElement,'src'],[HTMLAudioElement,'src'],[HTMLAnchorElement,'href']]){
  const d=Object.getOwnPropertyDescriptor(Type.prototype,property);if(d?.set)Object.defineProperty(Type.prototype,property,{...d,set(value){d.set.call(this,value==='/'?value:mapped(value))}})
 }
 for(const name of ['pushState','replaceState']){const native=history[name];history[name]=function(state,unused,url){return native.call(this,state,unused,url==null?url:mapped(url))}}
})()
