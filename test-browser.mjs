// Chrome in GitHub CI, disposable SQLite, all provider traffic intercepted.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
const dir=mkdtempSync(join(tmpdir(),'studio-browser-'));
const base='http://127.0.0.1:4211', password=randomUUID();
const proc=spawn(process.execPath,['server.mjs'],{stdio:['ignore','ignore','inherit'],env:{
 ...process.env,NODE_ENV:'test',PORT:'4211',HOST:'127.0.0.1',APP_ORIGIN:base,STUDIO_DB_MODE:'sqlite',DB_PATH:join(dir,'db.sqlite'),
 ADMIN_EMAIL:'admin@example.test',ADMIN_PASSWORD:password,STUDIO_AI_ENABLED:'0',
 GOOGLE_PICKER_CLIENT_ID:'fixture.apps.googleusercontent.com',GOOGLE_PICKER_API_KEY:'only-for-disposable-test',GOOGLE_PICKER_APP_ID:'12345678'
}});
const mockPicker=`
window.gapi={load:(_,o)=>o.callback()};
window.google={picker:{
 ViewId:{DOCS:'docs'},Action:{CANCEL:'cancel',PICKED:'picked'},
 DocsView:class{setIncludeFolders(){return this}setMimeTypes(){return this}setSelectFolderEnabled(){return this}},
 DocsUploadView:class{setIncludeFolders(){return this}},
 PickerBuilder:class{
  addView(view){if(view instanceof google.picker.DocsUploadView)this.upload=true;return this}
  setOAuthToken(){return this}setDeveloperKey(){return this}setAppId(){return this}setOrigin(){return this}
  setCallback(cb){this.cb=cb;return this}
  build(){return {dispose(){},setVisible:()=>setTimeout(()=>this.cb({action:'picked',docs:[{id:this.upload?'clip':'folder'}]}),5)}}
 }
}};`;
const mockAuth=`window.testAuth={oauth2:{initTokenClient:o=>({requestAccessToken:()=>o.callback({access_token:'fixture'})}),hasGrantedAllScopes:()=>true}};`;
let browser,n=0;
const ok=(value,label)=>{assert.ok(value,label);console.log('PASS Chrome',++n,label)};
try{
 for(let i=0;i<150;i++){
  try{if((await fetch(base+'/health')).ok)break}catch{}
  await new Promise(r=>setTimeout(r,50));
 }
 browser=await chromium.launch({channel:'chrome',headless:true});
 for(const width of [1280,375]){
  const context=await browser.newContext({viewport:{width,height:812}});
  const errors=[];
  context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin===base)return route.continue();
   if(url.hostname==='apis.google.com')return route.fulfill({contentType:'application/javascript',body:mockPicker+'google.accounts=window.testAuth;'});
   if(url.hostname==='accounts.google.com')return route.fulfill({contentType:'application/javascript',body:mockAuth+'if(window.google)google.accounts=window.testAuth;'});
   if(url.hostname==='www.googleapis.com'){
    const headers={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Headers':'authorization','Access-Control-Allow-Methods':'GET, OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
    const id=url.pathname.split('/').pop();
    return route.fulfill({headers,json:{id,mimeType:id==='clip'?'video/mp4':'application/vnd.google-apps.folder'}});
   }
   return route.abort();
  });
  const page=await context.newPage();
  context.setDefaultTimeout(9000);
  const field=name=>page.locator('#modal-form [name="'+name+'"]');
  const nav=key=>page.locator('[data-nav="'+key+'"]:visible').click();
  const fits=async (p,selector='html')=>p.locator(selector).evaluate(e=>e.scrollWidth<=e.clientWidth+1);
  await page.goto(base);
  await page.getByLabel('이메일').fill('admin@example.test');
  await page.getByLabel('비밀번호').fill(password);
  await page.getByRole('button',{name:'로그인'}).click();
  await nav('clients');
  await page.locator('[data-action="new-client"]').click();
  await field('name').fill('예시 '+width);
  await field('homepage').fill('https://example.test/');
  await field('instagram').fill('https://www.instagram.com/example/');
  await field('tone').fill('차분한 설명 '+width);
  ok(await fits(page,'dialog'),width+' px profile dialog fits');
  async function select(key,expected){
   const pending=page.waitForEvent('popup');
   await page.locator('[data-field="'+key+'"]').click();
   const popup=await pending;
   await popup.setViewportSize({width:Math.min(width,760),height:700});
   await popup.getByText('선택 준비 완료').waitFor();
   ok(await fits(popup)&&await popup.locator('.brand-logo').evaluate(e=>e.naturalWidth>0),width+' px '+key+' popup fits and displays logo');
   const closed=popup.waitForEvent('close');
   await popup.locator('#choose').click();await closed;
   await page.waitForFunction(([name,value])=>document.querySelector('#modal-form').elements.namedItem(name).value===value,[key,expected]);
   ok(await field(key).inputValue()===expected,width+' px '+key+' verified mock selection fills correct field');
  }
  await select('raw','https://drive.google.com/drive/folders/folder');
  await field('final').fill('https://drive.google.com/drive/folders/folder?usp=sharing');
  ok(await page.locator('#folder-alert').isVisible(),width+' px reused folder warning');
  await field('final').fill('https://drive.google.com/drive/folders/final');
  await field('reviewFolder').fill('https://drive.google.com/drive/folders/private');
  await page.locator('#modal-form button[type=submit]').click();
  await page.locator('dialog').waitFor({state:'hidden'});
  await nav('drive');
  ok(await page.getByText('검수 폴더 · 내부용').first().isVisible()&&await fits(page),width+' px library fits');
  await nav('contents');
  await page.locator('[data-action="new-content"]').click();
  await select('reviewUrl','https://drive.google.com/file/d/clip/view');
  await page.getByRole('button',{name:'취소',exact:true}).click();
  if(width>760)await page.locator('aside a[href$="#report"]').click();
  else{
   await page.locator('.topbar a[href="/studio-tools"]').click();
   await page.locator('#reportTab').click();
  }
  await page.getByText('등록된 성과가 없습니다.').waitFor();
  ok(await fits(page),width+' px report opens directly or from mobile tabs');
  await page.locator('#planTab').click();
  await page.locator('#brandReference summary').click();
  ok((await page.locator('#brandGuide').innerText()).includes('차분한 설명'),width+' px private brand reference available');
  assert.deepEqual(errors,[]);
  await context.close();
 }
 console.log(n+' browser checks passed. Google SDK and file responses are fixtures.');
}finally{
 await browser?.close();
 if(proc.exitCode===null&&proc.signalCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done}
 rmSync(dir,{recursive:true,force:true});
}
