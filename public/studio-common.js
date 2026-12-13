export const $=id=>document.getElementById(id);
const status=$('status');
export async function api(path,body){
 const res=await fetch('/api/'+path,{
  method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json'},
  credentials:'same-origin',...(body===undefined?{}:{body:JSON.stringify(body)})
 });
 const data=await res.json();
 if(!res.ok)throw Error(data.error||'요청 실패');
 if(['contents','production','script-confirm'].includes(path))try{
  const channel=new BroadcastChannel('studio-script-sync');channel.postMessage('changed');channel.close();
 }catch{}
 return data;
}
export function node(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n}
export function options(select,items){select.replaceChildren(...items.map(([value,label])=>{const o=node('option',label);o.value=value;return o}))}
export function show(e){status.textContent=e instanceof Error?e.message:String(e)}
export async function busy(button,fn){status.textContent='';button.disabled=true;try{await fn()}catch(e){show(e)}finally{button.disabled=false}}
