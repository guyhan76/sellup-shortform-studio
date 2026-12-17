// Chrome in GitHub CI, disposable SQLite, all provider traffic intercepted.
import {chromium} from 'playwright';
import {brief,rulePlan,speechGuide} from './planning.mjs';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
const dir=mkdtempSync(join(tmpdir(),'studio-browser-'));
const base='http://127.0.0.1:4211', password=randomUUID();
const proc=spawn(process.execPath,['server.mjs'],{stdio:['ignore','ignore','inherit'],env:{
 ...process.env,NODE_ENV:'test',PORT:'4211',HOST:'127.0.0.1',APP_ORIGIN:base,STUDIO_DB_MODE:'sqlite',DB_PATH:join(dir,'db.sqlite'),
 ADMIN_EMAIL:'admin@example.test',ADMIN_PASSWORD:password,STUDIO_AI_ENABLED:'0',SUPADATA_API_KEY:'',
 STUDIO_YOUTUBE_CLIENT_ID:'youtube-fixture.apps.googleusercontent.com',GOOGLE_PICKER_CLIENT_ID:'fixture.apps.googleusercontent.com',GOOGLE_PICKER_API_KEY:'only-for-disposable-test',GOOGLE_PICKER_APP_ID:'12345678'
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
const mockAuth=`window.google=window.google||{};window.testAuth={oauth2:{initTokenClient:o=>({requestAccessToken:()=>{window.testScope=[o.scope,o.include_granted_scopes];o.callback({access_token:'fixture'})}}),hasGrantedAllScopes:()=>true}};`;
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
  const incoming='WEBVTT\n\n00:00.000 --> 00:02.000\n가상 음성';
  let driveBody=Buffer.from(incoming),driveFormat='text/vtt',youtubeCalls=0,driveReads=0,noPermission=false;
  context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin===base)return route.continue();
   if(url.hostname==='apis.google.com')return route.fulfill({contentType:'application/javascript',body:mockPicker+'google.accounts=window.testAuth;'});
   if(url.hostname==='accounts.google.com')return route.fulfill({contentType:'application/javascript',body:mockAuth+'if(window.google)google.accounts=window.testAuth;'});
   if(url.hostname==='youtube.googleapis.com'){
    const headers={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Headers':'authorization','Access-Control-Allow-Methods':'GET, OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
    assert.equal(req.method(),'GET');assert.equal(req.headers().authorization,'Bearer fixture');
    youtubeCalls++;
    if(noPermission)return route.fulfill({headers,status:403,json:{error:'denied'}});
    if(url.pathname==='/youtube/v3/captions'){
     assert.equal(url.searchParams.get('videoId'),'Ab1_2-34567');
     const snippet={language:'ko',videoId:'Ab1_2-34567',status:'serving'};
     return route.fulfill({headers,json:{items:[{id:'speech',snippet:{...snippet,trackKind:'ASR'}},{id:'official',snippet}]}});
    }
    assert.equal(url.pathname,'/youtube/v3/captions/official');assert.equal(url.searchParams.get('tfmt'),'vtt');
    return route.fulfill({headers,contentType:'application/octet-stream',body:incoming});
   }
   if(url.hostname==='www.googleapis.com'){
    const headers={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Headers':'authorization','Access-Control-Allow-Methods':'GET, OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
    const id=url.pathname.split('/').pop();
    if(url.searchParams.get('fields')?.includes('canDownload')){
     return route.fulfill({headers,json:{id,name:'private-fixture.vtt',mimeType:driveFormat,trashed:false,size:String(driveBody.length),capabilities:{canDownload:true}}});
    }
    if(url.searchParams.get('alt')==='media'){
     driveReads++;return route.fulfill({headers,body:driveBody,contentType:driveFormat});
    }
    return route.fulfill({headers,json:{id,mimeType:id==='clip'?'video/mp4':'application/vnd.google-apps.folder'}});
   }
   return route.abort();
  });
  const page=await context.newPage();
  context.setDefaultTimeout(9000);
  const field=name=>page.locator('#modal-form [name="'+name+'"]');
  const nav=key=>page.locator(':is(aside,.mobile-nav) [data-nav="'+key+'"]:visible').click();
  const fits=async (p,selector='html')=>p.locator(selector).evaluate(e=>e.scrollWidth<=e.clientWidth+1);
  const reportRoute=width>760?'aside a[href="/reports"]':'.mobile-nav a[href="/reports"]';
  const goReport=async()=>{
   await page.locator(reportRoute).click();
   await page.locator('#insight').filter({hasText:/등록된 성과|콘텐츠·플랫폼/}).waitFor();
  };
  const reportLogin=await context.newPage();
  await reportLogin.goto(base+(width===375?'/reports':'/studio-tools#report'));
  await reportLogin.getByText('로그인하면 성과 보고서가 열립니다.').waitFor();
  await reportLogin.getByLabel('이메일').fill('admin@example.test');
  await reportLogin.getByLabel('비밀번호').fill(password);
  await reportLogin.getByRole('button',{name:'로그인'}).click();
  await reportLogin.locator('#insight').filter({hasText:/등록된 성과|콘텐츠·플랫폼/}).waitFor();
  ok(reportLogin.url()===base+'/reports'&&await reportLogin.locator('h1').innerText()==='성과 보고서'&&await fits(reportLogin),width+' px report sign-in resumes at independent document');
  await reportLogin.close();
  await context.clearCookies();
  await page.goto(base+(width===375?'/studio-tools#plan':'/?next=plan'));
  const heading=page.getByRole('heading',{name:'숏폼광고대행 관리센터',exact:true});
  await heading.waitFor();
  for(const w of width===375?[320,360,375]:[width]){
   await page.setViewportSize({width:w,height:812});
   ok(await fits(page)&&await heading.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().height<=parseFloat(getComputedStyle(el).lineHeight)+1),w+' px project name on one line');
  }
  await page.getByLabel('이메일').fill('admin@example.test');
  await page.getByLabel('비밀번호').fill(password);
  await page.getByRole('button',{name:'로그인'}).click();
  await page.locator('#planner').waitFor();
  ok(page.url()===base+'/studio-tools#plan'&&await fits(page),width+' px anonymous direct link resumes on the planner');
  await page.getByRole('link',{name:/관리센터/}).click();
  await nav('clients');
  await page.locator('[data-action="new-client"]').click();
  const email='customer'+width+'@example.test';
  await field('name').fill('예시 '+width);
  await field('businessNo').fill('111-22-33333');await field('representative').fill('예시 원장');
  await field('industry').fill('병원');await field('businessType').fill('보건업');
  await field('specialty').fill('피부과');await field('clientMemo').fill('내부 영업 기록 '+width);
  await field('email').fill(email);
  const profileFields={companyPhone:'02-0000-0000',contactPhone:'010-0000-0000',kakaoId:'Studio_'+width,companyAddress:'서울 예시로 12, 3층 "A&B"',taxInvoiceEmail:'billing+'+width+'@example.test'};
  for(const [key,value] of Object.entries(profileFields))await field(key).fill(value);
  ok(await field('contactPhone').getAttribute('type')==='tel'&&await field('companyPhone').getAttribute('type')==='tel'&&await field('taxInvoiceEmail').getAttribute('type')==='email'&&await fits(page,'dialog'),width+' px client contact form fits and uses tel and email inputs');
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
  const editProfile=async()=>page.locator('.client-card').filter({hasText:'예시 '+width}).locator('[data-action="edit-client"]').click();
  await page.reload();await nav('clients');await editProfile();
  const contactMatches=async()=> (await Promise.all(Object.entries(profileFields).map(async ([key,value])=>await field(key).inputValue()===value))).every(Boolean);
  ok(await contactMatches()&&await field('email').inputValue()===email,width+' px all five private fields survive reload with exact punctuation');
  profileFields.taxInvoiceEmail='new-billing'+width+'@example.test';
  await field('taxInvoiceEmail').fill(profileFields.taxInvoiceEmail);
  ok(await field('salesOwner').inputValue()==='대표이사'&&await field('serviceOwner').inputValue()==='대표이사',width+' px one person can hold both roles');
  await field('salesOwner').fill('영업 예시 '+width);
  await field('serviceOwner').fill('관리 예시 '+width);
  const fileScript='https://apis.google.com/js/api.js',archiveApi='https://www.googleapis.com/**';
  await page.route(fileScript,route=>route.fulfill({contentType:'application/javascript',body:mockPicker.replace("?'clip':'folder'","?'clip':'businessParent"+width+"'")+'google.accounts=window.testAuth;'}));
  let archiveMeta;
  const fixtureFolder='bizDocuments'+width,fixtureFile='bizCertificate'+width,parent='businessParent'+width;
  const certificate=Buffer.from('%PDF-1.7\nfixture\n%%EOF');
  const folderAttrs={mimeType:'application/vnd.google-apps.folder',capabilities:{canAddChildren:true},ownedByMe:true,shared:false,trashed:false};
  const archiveObjects=new Map([[parent,{id:parent,name:'예시 '+width,...folderAttrs}],...['folder','private','final'].map(id=>[id,{id,parents:[parent],...folderAttrs}])]);
  await page.route(archiveApi,async route=>{
   const req=route.request(),url=new URL(req.url()),id=url.pathname.split('/').at(-1);
   const headers={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Headers':'authorization,content-type,x-upload-content-type,x-upload-content-length','Access-Control-Allow-Methods':'GET, POST, PUT, OPTIONS','Access-Control-Expose-Headers':'Location'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   assert.equal(req.headers().authorization,'Bearer fixture');
   if(id==='generateIds')return route.fulfill({headers,json:{ids:[fixtureFile,fixtureFolder]}});
   if(req.method()==='GET'&&id==='files')return route.fulfill({headers,json:{files:[]}});
   if(req.method()==='GET')return route.fulfill({headers,status:archiveObjects.has(id)?200:404,json:archiveObjects.get(id)||{}});
   if(req.method()==='POST'&&!url.pathname.includes('upload')){
    const folder={...folderAttrs,...req.postDataJSON()};archiveObjects.set(folder.id,folder);
    return route.fulfill({headers,json:folder});
   }
   if(req.method()==='POST'){
    archiveMeta=req.postDataJSON();
    return route.fulfill({headers:{...headers,Location:req.url()+'&upload_id=fixture'},status:200,body:''});
   }
   assert.equal(req.method(),'PUT');
   assert.deepEqual(req.postDataBuffer(),certificate);
   archiveObjects.set(fixtureFile,{...folderAttrs,...archiveMeta,size:String(certificate.length),sha256Checksum:createHash('sha256').update(certificate).digest('hex')});
   return route.fulfill({headers,json:{id:fixtureFile}});
  });
  await page.locator('#save-files').click();
  await page.locator('#parent').click();
  await page.locator('#path').filter({hasText:'예시 '+width+' / 관리서류'}).waitFor();
  ok(await fits(page)&&await page.locator('#kinds button').count()===4,width+' px archive opens with private client folder and four document types');
  await page.locator('#local').setInputFiles({name:'등록증.pdf',mimeType:'application/pdf',buffer:certificate});
  await page.locator('#memo').fill('비공개 사업자 서류');
  await page.locator('#save').click();
  await page.locator('#status').filter({hasText:'1건 보관 완료'}).waitFor();
  ok(archiveObjects.get(fixtureFolder).parents[0]===parent&&archiveMeta.parents[0]===fixtureFolder&&await fits(page),width+' px archive saves verified file under selected client and 관리서류');
  await page.reload();
  await page.locator('article').getByText('정보 수정').click();
  await page.locator('#editMemo').fill('등록증 확인 완료');
  await page.locator('#editSave').click();
  await page.locator('article').getByText('등록증 확인 완료').waitFor();
  ok(await page.locator('article a').getAttribute('href')==='https://drive.google.com/file/d/'+fixtureFile+'/view'&&await fits(page),width+' px file and memo persist after reload');
  await page.unroute(fileScript);await page.unroute(archiveApi);
  await page.getByRole('link',{name:/거래처 목록/}).click();
  await page.locator('.client-card').filter({hasText:'예시 '+width}).getByText('서류 관리 1건').waitFor();
  await page.locator('[data-action="team-report"]').click();
  await page.locator('.team-card').filter({hasText:'영업 예시 '+width}).waitFor();
  await page.locator('[data-action="team-management"]').click();
  ok(await page.locator('.team-card').filter({hasText:'관리 예시 '+width}).isVisible()&&await fits(page),width+' px monthly manager and seller reports use separate assignments');
  await page.locator('[data-action="team-back"]').click();
  {
   await page.locator('[data-lg="open"]').click();
   await page.locator('#lg-search').fill('예시 '+width);
   const ledgerAccount=page.locator('.lg-name button').filter({hasText:'예시 '+width});
   await ledgerAccount.click();
   ok((await page.locator('#dlg').innerText()).includes('병원 / 보건업 / 피부과')&&await fits(page,'dialog'),width+' px private client detail keeps industry and specialty');
   await page.locator('#dlg [data-lg="contract"]').click();
   const ym=new Date(Date.now()+32400000).toISOString().slice(0,7);
   await field('contractDate').fill(ym+'-01');await field('agreementNo').fill('L-'+width);
   await page.locator('#bill-mode').selectOption('gross');
   await page.locator('[data-bill="quantity"]').fill('1');
   await page.locator('[data-bill="price"]').fill(String(width*1000));
   await page.locator('#bill-add').click();
   await page.locator('[data-bill="label"]').last().fill('촬영비');
   await page.locator('[data-bill="price"]').last().fill('110000');
   ok((await page.locator('#bill-total').innerText()).includes((width*1000+110000).toLocaleString('ko-KR'))&&await fits(page,'dialog'),width+' px gross line entry totals and fit');
   await page.locator('[data-drop-item]').last().click();
   ok((await page.locator('#bill-total').innerText()).includes((width*1000).toLocaleString('ko-KR')),width+' px removing a line recomputes totals');
   await page.locator('#modal-form button[type=submit]').click();
   await page.locator('dialog').waitFor({state:'hidden'});
   await page.locator('#lg-sort').selectOption('billed');
   ok((await page.locator('td.lg-sales').first().innerText()).includes((width*1000).toLocaleString('ko-KR')+'원')&&await fits(page),width+' px ledger opens sorted monthly sales with local table scrolling');
   await page.locator('[data-lg="tab"][data-tab="industry"]').click();
   await page.locator('.lg-name button').filter({hasText:'병원'}).click();
   ok(await page.locator('select[data-lg-filter="industry"]').inputValue()==='v:병원'&&await ledgerAccount.isVisible(),width+' px industry drill-down retains matching clients');
   await nav('dashboard');
   await page.locator('[data-lg-measure]').selectOption('billed');
   ok(await fits(page)&&await page.locator('#business-insights .lg-rank[data-key="specialty"]').filter({hasText:'피부과'}).isVisible(),width+' px dashboard ranks specialty by revenue');
   await page.locator('.lg-rank[data-key="businessType"]').filter({hasText:'보건업'}).click();
   ok(await page.locator('select[data-lg-filter="businessType"]').inputValue()==='v:보건업'&&await page.locator('#lg-sort').inputValue()==='billed',width+' px dashboard drill-down preserves sales ordering');
   await page.goto(base+'/#register');
   await page.reload();
   await page.locator('#lg-search').waitFor();
   ok(await ledgerAccount.isVisible()&&await fits(page),width+' px direct register link reopens saved admin data');
  }
  {
   await nav('finance');
   const card=page.locator('section.panel').filter({hasText:'예시 '+width});
   await card.locator('[data-slip=draft]').click();
   ok(await field('recipient_businessNo').inputValue()==='111-22-33333'&&await field('recipient_representative').inputValue()==='예시 원장',width+' px statement uses selected customer profile');
   await field('supplier_businessNo').fill('123-45-67890');
   await field('supplier_representative').fill('예시 대표');
   await field('supplier_address').fill('공급자 주소 예시');
   await field('remarks').fill('인쇄 전 검토 <서식>');
   await page.locator('#modal-form button[type=submit]').click();
   await page.locator('#sl-confirm').waitFor();
   ok((await page.locator('.sl-paper').innerText()).includes('미발급')&&await fits(page),width+' px preview fits without leaking outside scroll');
   await page.locator('#sl-edit').click();
   ok(await field('remarks').inputValue()==='인쇄 전 검토 <서식>',width+' px preview edit keeps draft values');
   await page.locator('#modal-form button[type=submit]').click();
   await page.locator('#sl-confirm').click();
   await page.locator('#sl-print').waitFor();
   const paper=await page.locator('.sl-paper').innerText();
   ok(paper.includes('예시 '+width)&&paper.includes('공급받는 자 보관용')&&paper.includes('인쇄 전 검토 <서식>')&&!paper.includes('내부 영업 기록'),width+' px issued copy includes public notes only');
   const verifyA4=async(expected=1)=>{
    await page.emulateMedia({media:'print'});
    const bytes=await page.pdf({preferCSSPageSize:true,printBackground:true});
    const pages=(bytes.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
    ok(pages===expected&&bytes.subarray(0,4).toString()==='%PDF'&&!await page.locator('#sl-print').isVisible(),width+' px A4 PDF without controls ('+pages+' pages)');
    await page.emulateMedia({media:'screen'});
   };
   await verifyA4();
   await page.locator('#sl-copy').selectOption({label:'공급자 보관용'});
   ok((await page.locator('.sl-paper').innerText()).includes('공급자 보관용'),width+' px supplier copy selection');
   await page.locator('#sl-back').click();
   await card.locator('[data-slip=history]').click();
   await page.locator('#dlg [data-slip=read]').click();
   await page.locator('#sl-print').waitFor();
   ok((await page.locator('.sl-paper').innerText())===paper,width+' px issued statement reopens unchanged');
   await page.locator('#sl-back').click();
   if(width===1280){
    await card.locator('[data-action="edit-contract"]').click();
    for(let line=1;line<=6;line++){
     await page.locator('#bill-add').click();
     await page.locator('[data-bill="label"]').last().fill('기획촬영편집'.repeat(8));
     await page.locator('[data-bill="size"]').last().fill('세로영상'.repeat(5));
     await page.locator('[data-bill="price"]').last().fill(String(11000*line));
    }
    await page.locator('#modal-form button[type=submit]').click();
    await page.locator('dialog').waitFor({state:'hidden'});
    ok((await card.innerText()).includes('계약이 발급 후 변경'),width+' px post-issue charge edit flagged');
    await card.locator('[data-slip=draft]').click();
    await field('recipient_address').fill('거래처사업장'.repeat(50));
    await field('remarks').fill('표준서식검증'.repeat(30));
    await page.locator('#modal-form button[type=submit]').click();
    await page.locator('#sl-confirm').click();
    await page.locator('#sl-print').waitFor();
    ok((await page.locator('.sl-paper').count())===2&&await page.getByText('2 / 2',{exact:true}).isVisible(),'Seven items repeat document number, party details and total on two sheets');
    await verifyA4(2);
    await page.locator('#sl-back').click();
   }
   await page.locator('[data-slip=blank]').click();
   ok(!(await page.locator('.sl-paper').innerText()).includes('예시 '+width),width+' px blank form excludes customer data');
   await verifyA4();
   await page.locator('#sl-back').click();
  }
  {
   const name='예시 '+width;
   const sf=k=>page.locator('#sf-dialog [data-sf="'+k+'"]');
   const write=(k,v)=>page.locator('#sf-body [name="'+k+'"]').fill(v);
   const saved=()=>page.locator('#sf-state').filter({hasText:'자동 저장 완료'}).waitFor();
   const waitEditor=()=>page.locator('#sf-body').waitFor();
   const sfClose=async()=>{await sf('close').click();await page.locator('#sf-dialog').waitFor({state:'hidden'})};
   await nav('clients');
   await page.locator('.client-card').filter({hasText:name}).locator('[data-forms-for]').click();
   await page.locator('#sf-library [data-type="proposal"]').click();
   ok((await field('clientId').locator('option:checked').innerText())===name,width+' px forms start with selected customer');
   await page.locator('#modal-form button[type=submit]').click();
   await waitEditor();
   const myTitle='제안서 제목 '+width;
   await write('title',myTitle);
   await write('goal','유효 문의 증가 · <노출> & 상담');
   await write('scope','영상 '+width+'편');
   await saved();
   ok(await fits(page)&&await fits(page,'#sf-dialog')&&await fits(page,'.sf-scroll'),width+' px forms editor fits and autosaves');
   await sf('checkpoint').click();
   await page.locator('#sf-state').filter({hasText:'버전 저장 완료'}).waitFor();
   await write('scope','검토 후 10편');
   await sfClose();
   await page.reload();await nav('forms');
   await page.locator('#sf-search').fill(myTitle);
   await page.locator('.sf-row').filter({hasText:myTitle}).click();
   ok(await page.locator('#sf-body [name=scope]').inputValue()==='검토 후 10편',width+' px closing flushes last edits and search reopens correct document');
   await page.locator('#sf-history').selectOption('1');
   await sf('restore').waitFor();
   ok((await page.locator('.sf-paper').innerText()).includes('영상 '+width+'편'),width+' px view archived revision');
   page.once('dialog',d=>d.accept());await sf('restore').click();await waitEditor();
   await sf('preview').click();
   await sf('convert').click();await waitEditor();
   ok(await page.locator('#sf-body [name=scope]').inputValue()==='영상 '+width+'편',width+' px proposal scope transferred to estimate');
   await write('validUntil','2099-12-31');
   await page.locator('#sf-body [data-bill="quantity"]').fill('10');
   await page.locator('#sf-body [data-bill="price"]').fill('100000');
   await saved();
   ok((await page.locator('#sf-body #bill-total').innerText()).includes('1,100,000원')&&await fits(page,'.sf-scroll'),width+' px quotation amount and fit');
   await sf('preview').click();
   await sf('finalize').waitFor();
   page.once('dialog',d=>d.accept());await sf('finalize').click();
   await sf('revise').waitFor();
   ok((await page.locator('.sf-paper').innerText()).includes('합계액 1,100,000원')&&await page.locator('#sf-drive').isVisible(),width+' px immutable estimate with download and Drive actions');
   const download=page.waitForEvent('download');await sf('word').click();
   ok((await download).suggestedFilename().endsWith('_확정.docx'),width+' px final Word document downloads');
   if(width===1280){
    const drivePath=await page.locator('#sf-drive').getAttribute('href');
    const archivePage=await context.newPage();await archivePage.goto(base+drivePath);
    await archivePage.locator('#selection').filter({hasText:'.docx'}).waitFor();
    ok((await archivePage.locator('#uploadTitle').innerText()).includes('견적서')&&await archivePage.locator('#submit').isVisible(),'Drive handoff stages selected estimate privately without uploading');
    await archivePage.close();
    await page.evaluate(()=>{window.print=()=>{}});
    await sf('print').click();
    await page.emulateMedia({media:'print'});
    // Chromium dispatches afterprint in page.pdf(), triggering removal of the print clone.
    ok(await page.locator('#sf-print').isVisible()&&!await page.locator('#sf-dialog').isVisible()&&!await page.locator('#app').isVisible()&&(await page.locator('#sf-print').innerText()).includes('1,100,000원'),'Forms print sheet omits editing and navigation controls');
    const bytes=await page.pdf({preferCSSPageSize:true,printBackground:true});
    const pages=(bytes.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
    ok(bytes.length>5000&&pages===1,'Forms A4 PDF contains one page of estimate data ('+pages+' pages, '+bytes.length+' bytes)');
    await page.emulateMedia({media:'screen'});
    await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
   }
   await sf('convert').click();await waitEditor();
   ok(await page.locator('#sf-body [data-bill=price]').inputValue()==='100000',width+' px agreement retains quotation pricing');
   await write('payment','검수 후 지급');
   await sfClose();
   await page.locator('[data-sfilter=type]').selectOption('contract');
   await page.locator('.sf-row').filter({hasText:name}).click();
   ok(await page.locator('#sf-body [name=payment]').inputValue()==='검수 후 지급',width+' px saved contract can be reopened and edited');
   await sfClose();
   await page.reload();await nav('forms');
   ok(await fits(page),width+' px forms list fits');
  }
  await nav('drive');
  ok(await page.getByText('검수 폴더 · 내부용').first().isVisible()&&await fits(page),width+' px library fits');
  await nav('contents');
  await page.locator('[data-action="new-content"]').click();
  await select('reviewUrl','https://drive.google.com/file/d/clip/view');
  await page.getByRole('button',{name:'취소',exact:true}).click();
  if(width===375){
   for(const w of [320,360,375]){
    await page.setViewportSize({width:w,height:812});
    ok(await fits(page,'.mobile-nav')&&await page.locator(reportRoute).isVisible()&&await page.locator('.mobile-nav a, .mobile-nav button').evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth+1)),w+' px all eight mobile menu items fit');
   }
  }
  const pageRequests=[];
  page.on('request',req=>pageRequests.push(new URL(req.url()).pathname));
  await goReport();
  ok(page.url()===base+'/reports'&&await fits(page)&&await page.locator('#printReport').isVisible(),width+' px report opens directly from admin navigation');
  ok(!pageRequests.some(p=>['/api/planning-config','/api/reference/connections','/studio-tools.js','/reference.js'].includes(p))&&await page.locator('#planner,#planForm,#tabs').count()===0,width+' px reports do not initialize planner or reference tools');
  await page.getByRole('link',{name:/관리센터/}).click();
  await page.locator('.shell').waitFor();
  pageRequests.length=0;
  await page.locator('.topbar a[href="/studio-tools"]').click();
  await page.locator('#reference').waitFor();
  ok(await page.locator('#reference').isVisible()&&await fits(page),width+' px reference-first studio');
  ok(await page.locator('h1').innerText()==='기획 대본 만들기'&&await page.locator('#reports,#tabs,#basicMode,#refMode,#metricForm').count()===0&&!pageRequests.includes('/api/performance-report')&&!pageRequests.includes('/reports.js'),width+' px top shortcut opens only the planner');
  await page.locator('#salesGuide summary').click();
  await page.locator('#salesProfile').selectOption('브랜드');
  await page.locator('#salesChannel').selectOption('미팅');
  ok((await page.locator('#salesExample').innerText()).includes('7. 견적')&&await fits(page),width+' px admin-only sales conversation');
  await page.locator('#salesGuide summary').click();
  ok(await page.locator('[data-source]').count()===4&&await page.locator('#openTopic').isHidden()&&await page.locator('#reelUrl').isVisible(),width+' px one source row and no redundant mode switch');
  ok(await page.locator('#reelTextTitle,#reelInput #reelText').count()===0&&await page.getByText('대본 직접 입력',{exact:true}).count()===1&&
   await page.locator('#spoken').isHidden()&&await page.locator('#textFile').isHidden()&&await page.locator('#refCaption').isHidden()&&await page.locator('#importDrive').isHidden()&&
   await page.locator('#loadReel').innerText()==='대본 추출하기'&&await page.locator('#question').count()===0&&await page.locator('#signal').isHidden(),width+' px link starts without duplicate editing, caption, Drive or comment question');
  await page.locator('[data-source=text]').click();
  ok(await page.locator('#spoken').isVisible()&&await page.locator('#textFile').isVisible()&&await page.locator('#action').isVisible()&&await page.locator('#refCaption').isVisible(),width+' px direct script tab opens the editor immediately');
  await page.locator('[data-source=link]').click();
  ok(await page.locator('#reelText').isHidden()&&await page.locator('#textImport').isHidden()&&await page.locator('#refCaption').isHidden()&&await page.locator('#importDrive').isHidden()&&await fits(page),width+' px returning to link hides unused inputs');
  await page.locator('[data-source=text]').click();
  await page.locator('#spoken').fill('원본 대사를 유지합니다.');
  await page.locator('#openTopic').click();
  await page.locator('#backToText').click();
  ok(await page.locator('#spoken').inputValue()==='원본 대사를 유지합니다.'&&await fits(page),width+' px topic helper returns to text without losing the original');
  await page.locator('#openTopic').click();
  await page.locator('#brandReference summary').click();
  ok((await page.locator('#brandGuide').innerText()).includes('차분한 설명'),width+' px private brand reference available');
  const clientName='예시 '+width,title='예시 영상 '+width;
  const date=new Date().toISOString().slice(0,10);
  const save=async p=>{
   await p.locator('#modal-form button[type=submit]').click();
   await p.locator('dialog').waitFor({state:'hidden'});
  };
  const back=async()=>{await page.getByRole('link',{name:/관리센터/}).click();await page.locator('.shell').waitFor()};
  const edit=async()=>{await page.locator('tr').getByText(title,{exact:true}).click()};
  await page.locator('#planClient').selectOption({label:clientName});
  for(const [key,value] of Object.entries({topic:title,problem:'매일 컵을 바꾸시나요?',benefit:'손잡이를 골라 사용'})){
   await page.locator('#planForm [name="'+key+'"]').fill(value);
  }
  await page.locator('#copyBrand').click();
  ok((await page.locator('[name=tone]').inputValue()).includes('차분한 설명'),width+' px selected brand values copied into editable fields');
  await page.locator('#planProfile').selectOption('퍼스널');
  await page.locator('#planSlot').selectOption('10');
  ok(await page.locator('#planForm [name=goal]').inputValue()==='상담',width+' px service conversion suggests consultation');
  await page.locator('#planSlot').selectOption('8');
  ok(await page.locator('#planForm [name=type]').inputValue()==='전문가형'&&await page.locator('#planForm [name=goal]').inputValue()==='저장'&&await fits(page),width+' px expert topic uses non-selling default');
  await page.locator('#planForm [name=goal]').selectOption('댓글');
  await page.locator('#planForm [name=type]').selectOption('노출형');
  ok(!(await page.locator('#planSlot').inputValue())&&await page.locator('#planForm [name=goal]').inputValue()==='댓글',width+' px custom type clears slot while preserving explicit goal');
  await page.locator('#planForm [name=goal]').selectOption('저장');
  await page.locator('#planForm button[type=submit]').click();
  await page.locator('#draftScript').waitFor();
  const script=await page.locator('#draftScript').inputValue();
  ok(['【헤드카피】','【인트로】','【본문】','【CTA】','촬영:'].every(t=>script.includes(t)),width+' px timed plan and filming directions');
  ok(script.includes('편집:')&&await fits(page)&&await page.locator('#revisePlan').isHidden(),width+' px disabled AI and edit cues');
  await page.locator('#savePlan').click();
  await page.getByText(/내부 기획으로 저장했습니다/).waitFor();
  // Isolated UI-only fixture. The server stays in disabled mode for the entire run.
  const aiPage=await context.newPage();
  await aiPage.route('**/api/planning-config',route=>route.fulfill({json:{ai:true}}));
  const requests=[];
  await aiPage.route('**/api/plan',route=>{
   const data=route.request().postDataJSON();requests.push(data);
   if(requests.length===2)return route.fulfill({status:502,json:{error:'모의 응답 오류'}});
   const plan=rulePlan(brief(data));
   plan.scenes[0].dialogue='다음 주에 어떤 일정이 있는지 달력에서 모두 확인해 보세요';
   plan.scenes[3].dialogue='여기다 적어두면';
   return route.fulfill({json:{...plan,mode:'ai',quality:{heads:['예시'],points:['공간','손잡이'],proof:['여기다'],selection:'예시',goal:'구매',issues:['주문 경로 확인']},speechGuide:speechGuide(30),concept:'예시',review:'모의 검토 '+requests.length}});
  });
  await aiPage.goto(base+'/?next=plan');
  await aiPage.locator('[data-source=text]').click();
  await aiPage.locator('#openTopic').click();
  await aiPage.locator('#mode').selectOption('ai');
  for(const [key,value] of Object.entries({topic:title,problem:'어떤 손잡이가 편한가요?',benefit:'손에 맞게 선택'})){
   await aiPage.locator('#planForm [name="'+key+'"]').fill(value);
  }
  await aiPage.locator('[name=presentation]').selectOption('1인 시연형');
  await aiPage.locator('[name=route]').fill('프로필 링크');
  const consent=aiPage.locator('input[name=consent]');
  await aiPage.locator('#generatePlan').click();
  ok(!requests.length&&await consent.isVisible(),width+' px explicit AI consent required');
  await consent.check();
  await aiPage.locator('#generatePlan').click();
  await aiPage.getByText('모의 검토 1').waitFor();
  const draft=aiPage.locator('#draftScript');
  const pace=aiPage.locator('#paceNote');
  const initialPace=await pace.innerText();
  ok(await pace.isVisible()&&['0–3초','11–23초','문장 끝','시연 과정'].every(t=>initialPace.includes(t)),width+' px long hook and incomplete short body flagged before saving');
  ok(requests[0].presentation==='1인 시연형'&&requests[0].route==='프로필 링크'&&await aiPage.getByText('주문 경로 확인').isVisible(),width+' px show quality warning and send explicit order route');
  const original=await draft.inputValue();
  await draft.fill(original.replace('다음 주에 어떤 일정이 있는지 달력에서 모두 확인해 보세요','일정 또 놓쳤어요?').replace('여기다 적어두면','먼저 달력에서 이번 주를 열어요. 화요일에는 티저, 금요일에는 음원 공개를 적어요. 두 팀의 날짜가 한눈에 들어오죠.'));
  ok(!/0–3초|11–23초/.test(await pace.textContent())&&requests.length===1,width+' px pacing updates locally after manual edits');
  ok(await aiPage.getByText(/편집 전 원안/).isVisible()&&await fits(aiPage),width+' px never endorse edited copy with original checks');
  await draft.fill('직접 편집한 원고');
  await aiPage.locator('#revisePlan').click();
  await aiPage.locator('#changes').fill('첫마디 압축');
  await consent.check();
  await aiPage.locator('#generatePlan').click();
  await aiPage.getByText('모의 응답 오류').waitFor();
  ok(await draft.inputValue()==='직접 편집한 원고'&&!await consent.isChecked()&&requests[1].revision.script==='직접 편집한 원고',width+' px failed revision preserves edits and clears consent');
  await consent.check();
  await aiPage.locator('#generatePlan').click();
  await aiPage.getByText('모의 검토 3').waitFor();
  await aiPage.locator('#restorePlan').click();
  ok(await draft.inputValue()==='직접 편집한 원고'&&await fits(aiPage)&&requests.length===3,width+' px restore last draft without another request');
  await aiPage.close();
  const ref=await context.newPage();
  const fixture={title:'출근 가방과 컵',quality:{heads:['타겟 직장인'],points:['공간','휴대'],proof:['손잡이'],selection:'휴대',goal:'저장',issues:['수치 근거 확인']},analysis:{hook:'상황부터 시작',need:'공간',transition:'고민을 보여준 뒤 소개',rhythm:'한 컷씩'},target:'출근하는 사람',headlines:['바쁜 아침','가방이 꽉 찼나요?','손잡이부터 접어 보세요'].map(text=>({text,empathy:4,benefit:5,curiosity:3,reason:'사용 장면'})),recommended:1,body:['또 안 들어가죠?','손잡이가 걸려요.','이 접이식 컵을 봐요.','손잡이를 접으면 옆 칸에 들어가요.'],cta:'저장해요.',caption:'접는 방법을 저장해요.',directions:'정면 촬영',review:'손잡이 확인'};
  let sourcePayload,savePayload,reads=0;
  const el=id=>ref.locator('#'+id);
  const centeredPicker=async id=>ok(await el(id).evaluate(input=>{
   const box=input.closest('.upload'),button=box.querySelector('.pickFile');
   const center=node=>{const r=node.getBoundingClientRect();return r.x+r.width/2};
   return input.type==='file'&&input.clientHeight>=44&&getComputedStyle(box).textAlign==='center'&&
    getComputedStyle(button).backgroundColor==='rgb(0, 0, 0)'&&button.clientHeight>=44&&
    Math.abs(center(box)-center(button))<1&&Math.abs(center(box)-center(input))<1;
  })&&await fits(ref),width+' px centered black upload control '+id);
  const more=async()=>{if(await el('morePanel').isHidden())await el('moreSources').click()};
  const settings=async()=>{if(await el('refFormat').isHidden())await ref.locator('#briefSettings>summary').click()};
  const clean=async()=>await ref.locator('#sourcePanel textarea:visible,#sourcePanel .check:visible,#importDrive:visible,#textFile:visible,#signal:visible').count()===0;
  await ref.route('**/api/planning-config',r=>r.fulfill({json:{ai:true}}));
  await ref.route('**/api/reference/plan',r=>{
   sourcePayload=r.request().postDataJSON();
   return r.fulfill({json:sourcePayload.format==='cardnews'?{...fixture,body:['월','화','수','목','금','토']}:fixture});
  });
  await ref.route('**/api/contents',r=>{savePayload=r.request().postDataJSON();return r.fulfill({json:{ok:true}})});
  await ref.goto(base+'/?next=plan');
  await el('planClient').selectOption({label:clientName});
  await ref.locator('[data-source=cards]').click();
  ok(await clean()&&await el('extractCards').isDisabled()&&await el('extractCards').isVisible(),width+' px card source only asks for images and blocks empty extraction');
  await more();await el('manualCards').click();
  await el('adaptOK').check();await el('adaptScript').click();
  ok(await el('adaptStatus').isVisible()&&!sourcePayload,width+' px missing card copy blocked');
  ok(await el('adaptStatus').innerText()==='레퍼런스 원문을 먼저 입력하세요.',width+' px empty card review reports the missing source');
  await el('slides').fill('첫 장 예문\n두 번째 장 예문');
  await el('refCaption').fill('기존 캡션');
  await settings();await el('refFormat').selectOption('cardnews');await el('signal').selectOption('댓글');
  await el('refProfile').selectOption('브랜드');
  await el('refSlot').selectOption('7');
  await el('refRoute').fill('가상 경로');
  await el('refTopic').fill('접이식 컵');
  await el('adaptScript').click();
  ok(!sourcePayload&&await fits(ref),width+' px no generation before consent');
  await el('adaptOK').check();await el('adaptScript').click();await el('refHead').waitFor();
  ok(!('question' in sourcePayload.reference)&&sourcePayload.reference.signal==='댓글'&&sourcePayload.reference.caption==='기존 캡션'&&sourcePayload.reference.slides.includes('첫 장')&&!sourcePayload.clientId&&(await el('refBody').inputValue()).includes('7장'),width+' px card source and target isolated');
  ok(sourcePayload.slot==='7'&&sourcePayload.type==='전문가형'&&sourcePayload.profile==='브랜드'&&sourcePayload.goal==='저장'&&!JSON.stringify(sourcePayload).includes('sales'),width+' px reference strategy with isolated sales examples');
  ok(sourcePayload.route==='가상 경로'&&await el('refStyleRow').isHidden()&&!await ref.getByText('수치 근거 확인').count()&&!await el('refQuality').count(),width+' px card route and internal diagnostics not displayed as homework');
  await ref.locator('#alternatives summary').click();
  await ref.locator('#choices button').first().click();
  ok(await el('refHead').inputValue()==='바쁜 아침'&&!await ref.getByText(/편집 전 원안|확인할 항목/).count(),width+' px editing a recommendation never shows stale issue lists');
  await el('backToBrief').click();
  const returnButton=el('adaptPanel').getByRole('button',{name:'작성된 기획 대본 보기'});
  const makeBox=await el('adaptScript').boundingBox(),returnBox=await returnButton.boundingBox();
  ok(Math.abs(makeBox.width-returnBox.width)<1&&Math.abs(makeBox.height-returnBox.height)<1&&returnBox.y-makeBox.y-makeBox.height>=10&&await fits(ref),width+' px equal-size script buttons with space');
  await returnButton.click();
  await el('refHead').waitFor();
  await el('refSave').click();
  await el('refSaved').filter({hasText:/내부 기획으로 저장/}).waitFor();
  ok(savePayload.clientId&&savePayload.shared===false&&savePayload.hook==='바쁜 아침'&&!JSON.stringify(savePayload).includes('기존 캡션')&&['【헤드카피】','【본문】','【행동문구】','8장'].every(s=>savePayload.script.includes(s))&&await fits(ref),width+' px three editable sections saved privately without source');
  await ref.reload();
  await ref.locator('[data-source=link]').click();
  await ref.route('**/api/reference/link',r=>r.fulfill({status:422,json:{error:'공개 영상 접근 제한'}}));
  await el('loadReel').click();
  ok(await el('mediaStatus').isVisible()&&!await el('spoken').isVisible()&&!await el('textFile').isVisible(),width+' px empty link validation does not reintroduce the manual editor');
  await el('reelUrl').fill('https://www.instagram.com/reel/test_clip/');
  await el('loadReel').click();await ref.getByText('공개 영상 접근 제한').waitFor();
  ok(await clean()&&await el('refNext').isHidden()&&!await el('spoken').inputValue(),width+' px denied link shows no forms or fabricated transcript');
  ok(await el('adaptPanel').isHidden()&&await el('loadReel').isEnabled(),width+' px failed link allows retry without advancing');
  ok(await el('fileRow').isVisible()&&await el('openOriginal').getAttribute('href')==='https://www.instagram.com/reel/test_clip/'&&await fits(ref),width+' px link recovery with inline file picker');
  ok(await el('openOriginal').isVisible()&&await el('morePanel').isHidden(),width+' px public original accessible without expanding extra fields');
  ok(await el('reelGuide').isVisible()&&!await el('switchCards').isVisible()&&await el('videoFileLabel').innerText()==='영상 또는 녹화본 첨부',width+' px failed Reel offers an inline recording instead of an album');
  await centeredPicker('reelFile');
  await ref.route('**/api/reference/link',r=>{
   const input=r.request().postDataJSON();
   assert.ok(input.allowTranscript&&input.url==='https://www.instagram.com/reel/test_clip/');
   return r.fulfill({json:{kind:'transcript',spoken:'공개 자막 첫 줄',caption:'게시물 소개',hasVideo:true}});
  },{times:1});
  await el('loadReel').click();
  await el('refSummary').filter({hasText:'공개 자막을'}).waitFor();
  ok(await el('spoken').inputValue()==='공개 자막 첫 줄'&&await el('importDrive').isHidden()&&await el('refCaption').isVisible()&&await el('refCaption').inputValue()==='게시물 소개'&&
    !await el('voice').isChecked()&&!await el('extractOK').isChecked()&&await el('loadReel').innerText()==='영상도 불러오기'&&await fits(ref),width+' px free IG transcript populates speech separately and disables duplicate voice extraction');
  await el('spoken').fill('수정한 대사');await el('editSource').click();
  await ref.route('**/api/reference/link',r=>{
   assert.equal(r.request().postDataJSON().allowTranscript,false);
   return r.fulfill({status:422,json:{error:'영상 원본 없음'}});
  },{times:1});
  await el('loadReel').click();await ref.getByText('영상 원본 없음').waitFor();
  ok(await el('spoken').inputValue()==='수정한 대사'&&await el('refCaption').inputValue()==='게시물 소개'&&await el('reelGuide').isVisible(),width+' px failed video follow-up retains edited transcript and caption');
  await ref.reload();
  await el('reelUrl').fill('https://other.example/reel/test_clip/');
  ok(!await el('openOriginal').isVisible(),width+' px untrusted link never opens');
  await el('reelUrl').fill('https://www.youtube.com/shorts/Ab1_2-34567');
  ok(await clean()&&await el('loadReel').isVisible(),width+' px Shorts paste does not expose a form');
  await el('reelUrl').fill('');
  ok(await el('reelText').isHidden()&&await el('textImport').isHidden()&&await el('refCaption').isHidden()&&await el('refNext').isHidden(),width+' px clearing unused link removes empty transcript fields');
  await el('reelUrl').fill('https://www.instagram.com/reel/test_clip/?share=test');
  await ref.route('**/api/reference/link',r=>r.fulfill({json:{kind:'caption',mediaIssue:'missing',caption:'비교하면서 고르기'}}),{times:1});
  await el('loadReel').click();await el('refCaption').waitFor();
  ok(await el('refCaption').inputValue()==='비교하면서 고르기'&&!await el('spoken').inputValue()&&await el('openOriginal').getAttribute('href')==='https://www.instagram.com/reel/test_clip/',width+' px caption fallback distinguished from speech and strips tracking');
  ok((await el('refSummary').innerText()).includes('캡션만')&&!await el('adaptOK').isChecked()&&await fits(ref),width+' px caption-only review requires fresh consent');
  ok((await el('refSummary').innerText()).includes('공개 영상과 자막'),width+' px caption-only preview gives a reason without inserting it into the script');
  await ref.locator('#sourceNotes summary').click();
  await el('spoken').fill('참고 대사');await el('subtitle').fill('참고 자막');await el('action').fill('손동작');
  await settings();await el('refProfile').selectOption('브랜드');await el('refSlot').selectOption('9');
  await el('adaptOK').check();await el('refConversion').fill('휴대용 컵 주문');
  ok(!await el('adaptOK').isChecked(),width+' px changing campaign intent clears approval');
  await el('refTopic').fill('출근용 컵');await el('adaptOK').check();await el('adaptScript').click();
  await el('refHead').waitFor();
  ok(sourcePayload.reference.action==='손동작'&&sourcePayload.reference.spoken==='참고 대사'&&!sourcePayload.url&&await fits(ref),width+' px reel text and movement survive review');
  ok(await el('refTitle').inputValue()===fixture.title&&await el('refIntro').inputValue()===fixture.body[0]&&
    await el('refProblem').inputValue()===fixture.body[1]&&await el('refBody').inputValue()===fixture.body[3]&&await el('refTransition').inputValue()===fixture.body[2]&&await el('refCTA').inputValue()===fixture.cta&&
    await el('refPost').inputValue()===fixture.caption&&await el('refHead').inputValue()===fixture.headlines[1].text,width+' px distinct title, recommended header, intro, solution, product transition, CTA and caption');
  await el('refHead').fill('이 문장은 첫 화면에서 전부 읽기에는 너무 길어서 반드시 줄여야 합니다.');
  ok(await el('hookNote').isVisible()&&await fits(ref),width+' px long manual hook gets a local hint');
  await el('refHead').fill(fixture.headlines[1].text);
  ok(await el('hookNote').isHidden()&&await el('refProblem').isVisible(),width+' px short hook clears the hint');
  await el('refProblem').fill('수정한 불편');await el('refIntro').fill('직접 쓴 인트로');await el('refTitle').fill('수정한 제목');await el('refPost').fill('수정한 캡션');
  await el('refRevise').click();await el('runRevision').click();
  ok(!sourcePayload.revision&&await el('revisionStatus').isVisible(),width+' px revision needs fresh consent');
  await ref.route('**/api/reference/plan',r=>r.fulfill({status:502,json:{error:'다시 쓰기 실패'}}),{times:1});
  await el('reviseOK').check();await el('runRevision').click();await el('revisionStatus').filter({hasText:'다시 쓰기 실패'}).waitFor();
  ok(!await el('reviseOK').isChecked()&&await el('refIntro').inputValue()==='직접 쓴 인트로',width+' px failed regeneration preserves edits and clears consent');
  await el('reviseOK').check();await el('runRevision').click();await el('refRestore').waitFor();
  ok(sourcePayload.slot==='9'&&sourcePayload.conversion==='휴대용 컵 주문'&&sourcePayload.type==='전문가형',width+' px revision keeps the original editorial role');
  ok(sourcePayload.revision.body.includes('직접 쓴 인트로')&&sourcePayload.revision.body.includes('수정한 불편')&&sourcePayload.revision.title==='수정한 제목'&&sourcePayload.revision.caption==='수정한 캡션'&&await fits(ref),width+' px regenerate from edits without a mandatory instruction');
  await el('refRestore').click();await el('refSave').click();await el('refSaved').filter({hasText:'내부 기획으로 저장'}).waitFor();
  ok(savePayload.title==='수정한 제목'&&savePayload.caption==='수정한 캡션'&&savePayload.script.includes(['【인트로】','직접 쓴 인트로','【문제 제기】','수정한 불편','【상품 전환】',fixture.body[2],'【문제 해결】',fixture.body[3]].join('\n'))&&savePayload.script.endsWith('【CTA】\n\n'+fixture.cta)&&!savePayload.shared,width+' px restored script saved with all sections');
  await ref.reload();
  await el('planClient').selectOption({label:clientName});
  await ref.locator('[data-source=text]').click();
  await el('spoken').fill('얼굴 시술 전에 팔자주름 상담을 받고 싶어요.');
  await el('refCaption').fill('댓글로 남기는 참고 문구');
  await el('refNext').click();
  ok(await el('refGoal').inputValue()==='상담',width+' px consultation intent supersedes purchase default');
  await settings();await el('refGoal').selectOption('저장');await el('refFacts').fill('가상 자료');
  await el('adaptOK').check();await el('adaptScript').click();await el('refHead').waitFor();
  ok(sourcePayload.goal==='저장',width+' px explicit action takes priority');
  await el('refTitle').fill('테스트 확정본 '+width);
  await el('backToBrief').click();await el('spoken').fill('아직 각색하지 않은 편집 문장');
  await el('adaptPanel').getByRole('button',{name:'작성된 기획 대본 보기'}).click();
  await el('refConfirm').click();await el('refSaved').filter({hasText:'확정 저장했습니다'}).waitFor();
  const firstHistoryLink=await el('refSaved').locator('a').getAttribute('href');
  await el('refHead').fill('이번 수정안 확인');
  await el('refConfirm').click();await el('refSaved').filter({hasText:'내부 수정본을 저장'}).waitFor();
  ok(await el('refSaved').locator('a').getAttribute('href')===firstHistoryLink,width+' px post-save edits reuse one production record');
  await ref.reload();
  await el('planClient').selectOption({label:clientName});await el('archiveToggle').click();
  await ref.locator('[data-filter=pair]').click();await el('archiveQuery').fill('팔자주름');
  await el('archiveList').getByText('테스트 확정본 '+width).click();
  const confirmedText=await el('archiveText').innerText();
  ok(fixture.body.every(s=>confirmedText.includes(s))&&confirmedText.indexOf(fixture.body[2])<confirmedText.indexOf(fixture.body[3])&&!(await el('archiveText').innerText()).includes('팔자주름'),width+' px saved final script retrieved after reload');
  await el('viewOriginal').click();
  ok((await el('archiveText').innerText()).includes('팔자주름')&&!(await el('archiveText').innerText()).includes('아직 각색하지')&&await fits(ref),width+' px source and generated copy stay bound across edits and reload');
  const productionHref=await el('archiveTitle').locator('a').getAttribute('href');
  const journalPage=await context.newPage();
  await journalPage.goto(base+productionHref);
  await journalPage.locator('[data-version="script-3"]').waitFor({timeout:9000});
  ok(firstHistoryLink===productionHref&&await journalPage.locator('.source-card').isVisible()&&await fits(journalPage,'dialog'),width+' px planner and archive lead to same reference, first plan and revisions');
  const syncHref=await journalPage.getByRole('link',{name:/대본 자동 저장/}).getAttribute('href');
  const syncView=await context.newPage();
  await syncView.route('https://www.googleapis.com/**',async route=>{
   const headers={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Headers':'authorization','Access-Control-Allow-Methods':'GET, OPTIONS'};
   if(route.request().method()==='OPTIONS')return route.fulfill({headers,status:204});
   assert.equal(route.request().method(),'GET');
   return route.fulfill({headers,json:{shared:true,ownedByMe:true}});
  });
  await syncView.goto(base+syncHref);
  await syncView.getByText(/연결 전/).waitFor({timeout:6500});
  const queued=await syncView.locator('#items').innerText();
  ok(queued.includes('레퍼런스 대본')&&queued.includes('기획 대본 V1.0')&&await fits(syncView),width+' px Drive sync preview fits without starting uploads');
  if(width===1280){
   await syncView.locator('#connect').click();
   await syncView.getByText('공유 설정 확인',{exact:true}).first().waitFor({timeout:6500});
   ok((await syncView.locator('#items').innerText()).includes('다시 저장')&&await fits(syncView),width+' px Drive sync refuses shared folder and offers retry');
  }else ok(queued.includes('폴더 확인'),width+' px duplicate client folders blocked');
  await syncView.close();
  await journalPage.close();
  await el('archiveQuery').fill('없는 문구 abcde');
  ok(await el('archiveView').isHidden()&&!await el('archiveList').locator('button').count(),width+' px clear stale detail on search');
  await ref.reload();
  const youtube='https://www.youtube.com/shorts/Ab1_2-34567';
  const tiktok='https://www.tiktok.com/@sample/video/7123456789012345678';
  await ref.route('**/api/reference/link',route=>{
   const request=route.request().postDataJSON();
   assert.equal(request.url,youtube);
   return route.fulfill({json:{kind:'metadata',platform:'youtube',title:'<b>가상 쇼츠 제목</b>',url:youtube}});
  },{times:1});
  await el('reelUrl').fill(youtube+'?si=dropme');
  ok(await el('platformLabel').innerText()==='유튜브 쇼츠'&&await el('openOriginal').getAttribute('href')===youtube,width+' px identify Shorts without a network call');
  await el('loadReel').click();await el('publicTitle').waitFor();
  ok(await el('publicTitle').inputValue()==='<b>가상 쇼츠 제목</b>'&&!await el('spoken').inputValue()&&await el('originalTitleRow').isHidden()&&await fits(ref),width+' px title shown as plain text and not a transcript');
  await el('refTopic').fill('예시 가방');
  ok((await el('refSummary').innerText()).includes('제목만')&&!await el('adaptOK').isChecked(),width+' px title-only scope visible before consent');
  await el('adaptOK').check();await el('adaptScript').click();await el('refHead').waitFor();
  ok(sourcePayload.channel==='youtube'&&sourcePayload.reference.kind==='metadata'&&!sourcePayload.reference.spoken&&!JSON.stringify(sourcePayload).includes('Ab1_2-34567')&&(await el('refLabel').innerText()).includes('영상 미확인'),width+' px metadata-only plan cannot claim video review');
  await ref.reload();
  const openImport=async id=>{
   const pending=ref.waitForEvent('popup');
   await el(id).click();
   const popup=await pending;
   await popup.setViewportSize({width:Math.min(width,600),height:730});
   return popup;
  };
  await el('reelUrl').fill(youtube+'?si=dropme');
  await more();  await el('importYouTube').waitFor();
  ok(youtubeCalls===0&&await el('youtubePage').getAttribute('href')==='https://www.youtube.com/watch?v=Ab1_2-34567'&&await fits(ref),width+' px optional YouTube path cleans watch URL and never auto-connects');
  const captions=await openImport('importYouTube');
  await captions.locator('#connect:enabled').waitFor();
  ok(youtubeCalls===0&&await fits(captions)&&await el('reelUrl').isDisabled(),width+' px user gesture required to query, link locked during popup');
  await captions.locator('#connect').click();await captions.locator('#tracks').waitFor();
  const scope=await captions.evaluate(()=>window.testScope);
  ok(scope[0]==='https://www.googleapis.com/auth/youtube.force-ssl'&&scope[1]===false&&youtubeCalls===1&&await captions.locator('#tracks').inputValue()==='official'&&await fits(captions),width+' px isolated OAuth and explicit track choice');
  await captions.locator('#connect').click();await el('mediaStatus').filter({hasText:/YouTube 대사/}).waitFor();
  ok(youtubeCalls===2&&await el('spoken').inputValue()==='가상 음성'&&await el('refNext').isEnabled()&&!await el('extractOK').isChecked(),width+' px tracks converted to actual dialogue without AI');
  await el('refNext').click();await settings();
  ok(await el('refChannel').isVisible()&&(await el('refChannel').locator('option').first().innerText()).includes('유튜브')&&!await el('adaptOK').isChecked(),width+' px channel inferred even without public metadata lookup');
  await el('editSource').click();
  noPermission=true;
  const denied=await openImport('importYouTube');
  await denied.locator('#connect').click();await denied.locator('#status').filter({hasText:/편집 권한/}).waitFor();
  const closed=denied.waitForEvent('close');await denied.locator('#cancel').click().catch(err=>{if(!denied.isClosed())throw err});await closed;
  await el('mediaStatus').filter({hasText:/취소/}).waitFor();
  ok(youtubeCalls===3&&await el('spoken').inputValue()==='가상 음성',width+' px permission denial preserves original with no retry');
  await ref.reload();
  await el('reelUrl').fill(tiktok);
  ok(await el('importDrive').isHidden()&&await el('refCaption').isHidden(),width+' px pasting a link does not request files or a duplicate caption');
  await el('loadReel').click();await el('mediaStatus').filter({hasText:'공개 영상 접근 제한'}).waitFor();await more();await el('importDrive').waitFor();
  ok(await el('importDrive').innerText()==='Drive에서 파일 1개 선택',width+' px single-file Drive fallback labeled explicitly');
  ok(!await el('importYouTube').isVisible()&&!await el('youtubeHelp').isVisible(),width+' px YouTube tools hidden on TikTok links');
  const cancelled=await openImport('importDrive');
  await cancelled.locator('#choose:enabled').waitFor();
  const nonce=new URLSearchParams(new URL(cancelled.url()).hash.slice(1)).get('nonce');
  await ref.evaluate(nonce=>window.postMessage({type:'studio-drive-reference',nonce,format:'txt',blob:new Blob(['wrong source'])},location.origin),nonce);
  await cancelled.evaluate(()=>window.opener.postMessage({type:'studio-drive-reference',nonce:'incorrect',format:'txt',blob:new Blob(['wrong nonce'])},location.origin));
  await el('cancelImport').click();await el('mediaStatus').filter({hasText:/취소/}).waitFor();
  ok(driveReads===0&&!await el('spoken').inputValue()&&await el('reelUrl').isEnabled(),width+' px wrong window and nonce ignored, import cancellable');
  const drive=await openImport('importDrive');
  await drive.locator('#choose:enabled').waitFor();
  ok(await fits(drive)&&(await drive.locator('#picker-title').innerText()).includes('레퍼런스'),width+' px Drive import popup fits');
  await drive.locator('#choose').click();await el('mediaStatus').filter({hasText:/Drive 대사/}).waitFor();
  ok(driveReads===1&&await el('spoken').inputValue()==='가상 음성'&&await fits(ref),width+' px permission-checked Drive subtitle enters planning screen');
  await el('refNext').click();await el('refTopic').fill('가상 대사');await el('adaptOK').check();await el('adaptScript').click();await el('refHead').waitFor();
  ok(sourcePayload.channel==='tiktok'&&sourcePayload.reference.spoken==='가상 음성'&&!/private-fixture|7123456789012345678|Bearer/.test(JSON.stringify(sourcePayload)),width+' px imported text omits link, file name and account credentials');
  await ref.reload();
  await ref.route('**/api/reference/link',route=>route.fulfill({json:{kind:'metadata',platform:'tiktok',title:'틱톡 문구',url:tiktok}}),{times:1});
  await el('reelUrl').fill('https://vt.tiktok.com/Z1234567/');
  await el('loadReel').click();await el('publicTitle').waitFor();
  ok(await el('openOriginal').getAttribute('href')===tiktok&&await el('publicTitle').inputValue()==='틱톡 문구'&&await el('publicInfo').isVisible()&&await el('refCaption').isHidden(),width+' px TikTok short share resolves without duplicate post copy');
  await el('editSource').click();await more();
  await centeredPicker('textFile');
  const subtitleFile=(name,contents)=>el('textFile').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(contents)});
  await subtitleFile('example.srt','1\n00:00:00,000 --> 00:00:01,000\n첫 장면');
  await el('textStatus').filter({hasText:/입력했습니다/}).waitFor();
  ok(await el('spoken').inputValue()==='첫 장면'&&await el('refNext').innerText()==='원문 다시 보기'&&await fits(ref),width+' px subtitle import on the same link page');
  await subtitleFile('invalid.vtt','not a caption');await el('textStatus').filter({hasText:/문장이 없습니다/}).waitFor();
  ok(await el('spoken').inputValue()==='첫 장면',width+' px invalid subtitles preserve transcript');
  await el('refNext').click();await settings();await el('refChannel').selectOption('instagram');await el('refTopic').fill('예시');await el('adaptOK').check();await el('adaptScript').click();await el('refHead').waitFor();
  ok(sourcePayload.reference.publicTitle==='틱톡 문구'&&sourcePayload.reference.spoken==='첫 장면'&&sourcePayload.channel==='instagram'&&!sourcePayload.reference.url,width+' px source and posting platform are independent');
  await ref.reload();
  await ref.route('**/api/reference/link',r=>r.fulfill({json:{kind:'link',platform:'tiktok',url:tiktok}}),{times:1});
  let playerVisits=0;
  await ref.route('https://www.tiktok.com/player/v1/**',r=>{
   playerVisits++;
   const u=new URL(r.request().url());
   assert.equal(u.pathname,'/player/v1/7123456789012345678');
   assert.equal(u.searchParams.get('autoplay'),'0');assert.equal(u.searchParams.get('description'),'1');
   assert.equal(r.request().headers().referer,undefined);
   return r.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><main>모의 재생 화면</main>'});
  });
  await el('reelUrl').fill(tiktok);await el('loadReel').click();await el('fileRow').waitFor();
  ok(await clean()&&!await el('publicInfo').isVisible()&&!(await el('refCaption').inputValue())&&await fits(ref),width+' px TikTok without description offers video fallback');
  ok(await el('refNext').isHidden()&&!await el('adaptOK').isVisible(),width+' px link alone is not a transcript');
  await more();
  ok(playerVisits===0&&await el('watchTikTok').isVisible(),width+' px player opt-in without automatic third-party request');
  await el('watchTikTok').click();
  const samplePlayer=ref.frameLocator('#watchBox iframe');
  try{await samplePlayer.getByText('모의 재생 화면').waitFor()}
  catch(error){
   console.log('Player fixture',playerVisits,await ref.locator('#watchBox iframe').count(),ref.frames().map(frame=>new URL(frame.url()).origin));
   throw error;
  }
  ok(playerVisits===1&&await fits(ref)&&!await el('spoken').inputValue(),width+' px isolated TikTok viewer leaves transcript empty');
  await subtitleFile('sample.txt','샘플 대사');await el('textStatus').filter({hasText:/입력했습니다/}).waitFor();
  ok(!await el('sourceNotice').isVisible(),width+' px stale source warning cleared on entry');
  await el('reelUrl').fill(youtube);
  ok(await ref.locator('#watchBox iframe').count()===0&&!await el('watchRow').isVisible()&&await el('spoken').inputValue()==='샘플 대사',width+' px link change closes player and preserves typed text');
  await ref.reload();await ref.locator('[data-source=text]').click();
  await subtitleFile('copy.txt','가상 대본');
  await el('textStatus').filter({hasText:/입력했습니다/}).waitFor();
  ok(await el('spoken').inputValue()==='가상 대본'&&!await el('linkRow').isVisible()&&await fits(ref),width+' px direct script without a link');
  await el('spoken').fill('0:00 처음\n0:03 다음');
  ref.once('dialog',dialog=>dialog.accept());
  await el('cleanTimes').click();
  ok(await el('spoken').inputValue()==='처음\n다음'&&!await el('cleanTimes').isVisible(),width+' px optional cleanup after a paste');
  await el('spoken').fill('');
  const paste=text=>el('spoken').evaluate((box,text)=>{
   const clipboardData=new DataTransfer();clipboardData.setData('text/plain',text);
   box.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData}));
  },text);
  const raw='0:00 첫마디\n0:03\n두 번째';
  await paste(raw);
  ok(await el('spoken').inputValue()==='첫마디\n두 번째'&&await el('undoText').isVisible(),width+' px paste removes confirmed time codes locally');
  await el('undoText').click();
  ok(await el('spoken').inputValue()===raw&&!await el('undoText').isVisible(),width+' px pasted transcript can revert to the original');
  await ref.reload();
  await ref.locator('[data-source=file]').click();
  await el('reelFile').waitFor();
  ok(await clean()&&await el('extractReel').isDisabled()&&await el('extractReel').innerText()==='대본 추출하기',width+' px file tab begins with just upload and extraction');
  await centeredPicker('reelFile');
  // Local, synthetic WebM with a tone, no microphones or external media.
  const movie=Buffer.from(await ref.evaluate(async()=>{
   const c=document.createElement('canvas');c.width=100;c.height=160;
   const g=c.getContext('2d'),stream=c.captureStream(10);
   const ac=new AudioContext(),dest=ac.createMediaStreamDestination(),tone=ac.createOscillator();
   tone.connect(dest);tone.start();await ac.resume();stream.addTrack(dest.stream.getAudioTracks()[0]);
   const record=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8,opus'});
   const chunks=[];record.ondataavailable=e=>chunks.push(e.data);
   const done=new Promise(resolve=>{record.onstop=resolve});
   record.start();
   for(let i=0;i<12;i++){
    g.fillStyle=i%2?'#333':'#eee';g.fillRect(0,0,100,160);
    await new Promise(r=>setTimeout(r,100));
   }
   record.stop();await done;stream.getTracks().forEach(t=>t.stop());await ac.close();
   return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
  }));
  let extracted;
  await ref.route('**/api/reference/extract',r=>{
   reads++;extracted=r.request().postDataJSON();
   return r.fulfill({json:{title:'화면 속 제목',caption:'게시물 캡션 원문',spoken:'테스트 음성',subtitle:'예시 자막',action:'장면 전환',warnings:[]}});
  });
  await el('reelFile').setInputFiles({name:'sample.webm',mimeType:'video/webm',buffer:movie});
  await el('extractReel').waitFor({timeout:16000});
  await el('extractReel').click();
  ok(!reads&&await fits(ref),width+' px real video loads without triggering an AI call');
  await el('extractOK').check();await el('extractReel').click();
  await el('spoken').waitFor({timeout:20000});
  ok(await el('originalTitle').inputValue()==='화면 속 제목'&&await el('refCaption').inputValue()==='게시물 캡션 원문'&&await el('spoken').isEditable()&&await el('adaptScript').innerText()==='대본 만들기',width+' px extraction shows title, body and caption');
  await ref.locator('#sourceNotes summary').click();
  ok(await el('subtitle').isEditable()&&await el('action').isEditable(),width+' px original screen details still editable on request');
  ok(reads===1&&extracted.audio.startsWith('UklG')&&extracted.frames.length>=2&&extracted.frames[0].jpg.startsWith('/9j')&&await el('spoken').inputValue()==='테스트 음성'&&!await el('extractOK').isChecked(),width+' px real WAV and JPEG extraction, mock transcript');
  await el('adaptOK').check();await el('adaptScript').click();await el('refHead').waitFor();
  ok(sourcePayload.topic==='레퍼런스와 같은 주제'&&sourcePayload.reference.title==='화면 속 제목'&&sourcePayload.reference.caption==='게시물 캡션 원문'&&sourcePayload.reference.spoken==='테스트 음성',width+' px extracted title and copy can go straight to same-topic generation');
  await ref.reload();
  const reel='https://www.instagram.com/reel/test_clip/';
  const bundle=new FormData();
  bundle.append('caption','영상에 딸린 공개 캡션');
  bundle.append('video',new Blob([movie],{type:'video/webm'}),'sample.webm');
  const response=new Response(bundle);
  const bundledBody=Buffer.from(await response.arrayBuffer());
  await ref.route('**/api/reference/link',r=>{
   assert.ok(r.request().postDataJSON().includeVideoCaption);
   return r.fulfill({contentType:response.headers.get('content-type'),body:bundledBody});
  },{times:1});
  await el('reelUrl').fill(reel);await el('loadReel').click();await el('preview').waitFor({timeout:16000});
  ok(await el('preview').isVisible()&&await el('refCaption').inputValue()==='영상에 딸린 공개 캡션'&&
   await el('importDrive').isHidden()&&await el('refCaption').isHidden()&&!await el('spoken').inputValue()&&reads===1&&await fits(ref),
   width+' px video and editable public caption received together with no transcription request');
  await el('reelUrl').fill('https://www.instagram.com/reel/other_clip/');
  ok(await el('refCaption').isHidden()&&!await el('refCaption').inputValue()&&await el('preview').isHidden(),width+' px no previous automatic caption on a different link');
  await ref.reload();
  await el('reelUrl').fill(reel);
  await el('loadReel').click();await el('reelGuide').waitFor();
  await el('reelFile').setInputFiles({name:'screen.webm',mimeType:'video/webm',buffer:movie});
  await el('extractReel').waitFor({timeout:16000});
  ok(await el('preview').isVisible()&&!await el('reelGuide').isVisible()&&await el('reelUrl').inputValue()===reel&&reads===1&&!await el('extractOK').isChecked()&&await fits(ref),width+' px failed link accepts device recording without charge or losing reference');
  // Only a synthetic canvas and tone. No screen, microphone or external AI.
  await ref.reload();
  await ref.evaluate(()=>{
   let request=0;
   navigator.mediaDevices.getDisplayMedia=async constraints=>{
    if(!constraints.audio||constraints.systemAudio!=='exclude'||constraints.selfBrowserSurface!=='exclude')throw Error('constraints');
    request++;
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    const stream=canvas.captureStream(12),track=stream.getVideoTracks()[0];
    track.getSettings=()=>({displaySurface:request===1?'monitor':'browser'});
    window.captureStreamFixture=stream;
    if(request>=3){
     const ac=new AudioContext(),out=ac.createMediaStreamDestination(),tone=ac.createOscillator();
     tone.connect(out);tone.start();await ac.resume();stream.addTrack(out.stream.getAudioTracks()[0]);
     let n=0;
     const timer=setInterval(()=>{
      if(track.readyState==='ended'){clearInterval(timer);ac.close();return}
      ctx.fillStyle=++n%2?'#111':'#fff';ctx.fillRect(0,0,300,150);
      window.fixtureFrames=n;
     },80);
    }
    return stream;
   };
  });
  const released=()=>ref.evaluate(()=>window.captureStreamFixture.getTracks().every(t=>t.readyState==='ended'));
  await el('reelUrl').fill(reel);
  ok(await el('tabCapture').isHidden(),width+' px no recording prompt before failed public lookup');
  await el('loadReel').click();await el('captureStart').click();
  await el('mediaStatus').filter({hasText:'전체 화면'}).waitFor();
  ok(await released()&&await el('preview').isHidden(),width+' px refuse and release a non-tab surface');
  await el('captureStart').click();await el('mediaStatus').filter({hasText:'탭 오디오 공유를 켜고'}).waitFor();
  ok(await released()&&await el('preview').isHidden(),width+' px silent tab released immediately');
  await el('captureStart').click();await el('captureCancel').click();
  await el('mediaStatus').filter({hasText:'녹화를 취소'}).waitFor();
  ok(await released()&&await el('preview').isHidden()&&await el('reelUrl').isEnabled(),width+' px cancellation discards local capture');
  await el('captureStart').click();await el('captureEnd').waitFor();
  await ref.waitForFunction(()=>window.fixtureFrames>=16);
  ok(await el('reelUrl').isDisabled()&&await fits(ref),width+' px capture locks reference without overflow');
  if(width===1280)await el('captureEnd').click();
  else await ref.evaluate(()=>window.captureStreamFixture.getVideoTracks()[0].dispatchEvent(new Event('ended')));
  await el('preview').waitFor({timeout:16000});
  ok(await released()&&await el('reelUrl').inputValue()===reel&&!await el('extractOK').isChecked()&&reads===1&&await fits(ref),
   width+' px real MediaRecorder preview remains local with source intact until consent');
  await el('removeReel').click();
  ok(await el('captureStart').isVisible()&&await el('preview').isHidden(),width+' px a discarded preview can be recorded again');
  await el('reelUrl').fill(youtube);
  ok(await el('tabCapture').isHidden(),width+' px changing platform clears Reel capture');
  await ref.reload();
  await ref.locator('[data-source=file]').click();await more();
  driveFormat='video/webm';driveBody=movie;
  const driveMovie=await openImport('importDrive');
  await driveMovie.locator('#choose').click();
  await el('mediaStatus').filter({hasText:/Drive 영상/}).waitFor({timeout:16000});
  ok(driveReads===2&&await el('preview').isVisible()&&!await el('extractOK').isChecked()&&reads===1,width+' px Drive video decodes locally with no automatic AI request');
  ok(await el('textFile').isVisible()&&!await el('spoken').isVisible()&&await ref.locator('#reelText summary').count()===0,width+' px Drive video accepts subtitle files without a manual input menu');
  await subtitleFile('copy.vtt',incoming);await el('textStatus').filter({hasText:/입력했습니다/}).waitFor();
  ok(!await el('voice').isChecked()&&!await el('extractOK').isChecked()&&await el('visual').isChecked()&&await el('spoken').inputValue()==='가상 음성',width+' px importing captions disables duplicate voice transcription');
  driveFormat='text/vtt';driveBody=Buffer.from(incoming.replace('가상 음성','추가 자막'));
  const driveSubtitles=await openImport('importDrive');
  ref.once('dialog',dialog=>dialog.accept());
  await driveSubtitles.locator('#choose').click();await el('mediaStatus').filter({hasText:/Drive 대사/}).waitFor();
  ok(driveReads===3&&await el('preview').isVisible()&&await el('spoken').inputValue()==='추가 자막'&&
   !await el('voice').isChecked()&&reads===1,width+' px a separate Drive subtitle selection retains video without a paid request');
  driveFormat='video/webm';driveBody=Buffer.from('invalid video');
  const invalid=await openImport('importDrive');
  await invalid.locator('#choose').click();await el('mediaStatus').filter({hasText:/영상을 읽을 수 없습니다/}).waitFor({timeout:15000});
  ok(await el('preview').isVisible()&&await el('spoken').inputValue()==='추가 자막'&&await fits(ref),width+' px invalid replacement retains last video and script');
  await ref.reload();
  const images=await ref.evaluate(()=>['여행 전 확인','컵을 접어요','게시물 본문'].map((title,i)=>{
   const c=document.createElement('canvas');c.width=480;c.height=600;
   const ctx=c.getContext('2d');ctx.fillStyle=['#ffffff','#ffeddd','#eeeeff'][i];ctx.fillRect(0,0,480,600);
   ctx.fillStyle='#202020';ctx.font='bold 32px sans-serif';ctx.fillText(title,20,120);
   return c.toDataURL('image/png');
  }));
  let cardCalls=0,cardPayload;
  await ref.route('**/api/reference/cards',r=>{
   cardCalls++;cardPayload=r.request().postDataJSON();
   return r.fulfill({json:{title:'여행 전 확인',count:2,slides:'1장 · 여행 전 확인\\n2장 · 컵을 접어요',scenes:'2장 · 접이식 컵',caption:cardPayload.captionImage?'게시물 본문':''}});
  });
  await ref.route('**/api/reference/link',r=>r.fulfill({json:{kind:'cards',photos:images.slice(0,2),caption:'링크의 원문'}}),{times:1});
  await el('reelUrl').fill('https://www.instagram.com/p/example_album/');
  await el('loadReel').click();
  await el('cardStrip').locator('img').last().waitFor();
  ok(await el('refCaption').inputValue()==='링크의 원문'&&await el('slides').isHidden()&&await el('fileRow').isHidden()&&await fits(ref),width+' px link detects album, populates caption and previews');
  await el('extractCards').click();
  ok(!cardCalls&&!await el('slides').inputValue(),width+' px link preview never triggers paid analysis');
  await el('cardOK').check();await el('extractCards').click();
  await el('slides').waitFor();
  ok(await el('originalTitle').inputValue()==='여행 전 확인'&&await el('refFormat').inputValue()==='shortform',width+' px cards default to short video with original cover title');
  ok(cardCalls===1&&cardPayload.photos.length===2&&!cardPayload.captionImage&&!JSON.stringify(cardPayload).includes('링크의 원문')&&await el('refCaption').inputValue()==='링크의 원문'&&await el('cardScenes').inputValue()==='2장 · 접이식 컵'&&!await el('cardOK').isChecked(),width+' px separate photo descriptions and existing caption retained');
  await el('slides').fill('수정한 문구');
  await settings();await el('refFormat').selectOption('cardnews');
  await el('refTopic').fill('휴대 컵');await el('adaptOK').check();await el('adaptScript').click();
  await el('refHead').waitFor();
  ok(sourcePayload.reference.slides==='수정한 문구'&&sourcePayload.reference.scenes.includes('접이식 컵')&&sourcePayload.format==='cardnews'&&!JSON.stringify(sourcePayload).includes('/9j')&&await fits(ref),width+' px edit and adapt without original images');
  await ref.reload();
  await el('reelUrl').fill('https://www.instagram.com/p/another_album/');await el('loadReel').click();
  await el('switchCards').click();
  const photoFile=i=>({name:'card-'+i+'.png',mimeType:'image/png',buffer:Buffer.from(images[i].split(',')[1],'base64')});
  await centeredPicker('cardFiles');
  await el('cardFiles').setInputFiles([photoFile(1),photoFile(0)]);
  await el('cardStrip').locator('img').last().waitFor();
  const lastPhoto=await el('cardStrip').locator('img').last().getAttribute('src');
  await el('cardOK').check();await ref.getByRole('button',{name:'2장 앞으로'}).click();
  ok(await el('cardStrip').locator('img').first().getAttribute('src')===lastPhoto&&!await el('cardOK').isChecked(),width+' px offline reorder resets consent');
  await more();  await el('captionFile').setInputFiles(photoFile(2));await el('captionPreview').waitFor();
  await centeredPicker('captionFile');
  await el('cardOK').check();await el('extractCards').click();await el('slides').waitFor();
  ok(cardCalls===2&&cardPayload.photos[0]===lastPhoto.split(',')[1]&&cardPayload.captionImage.startsWith('/9j')&&await el('refCaption').inputValue()==='게시물 본문'&&await fits(ref),width+' px failed link to multi-photo and caption screenshot');
  await el('slides').fill('꼭 보존할 수기 문구');await el('editSource').click();
  await ref.route('**/api/reference/cards',r=>r.fulfill({status:502,json:{error:'일시적 판독 실패'}}),{times:1});
  ref.once('dialog',d=>d.accept());
  await el('cardOK').check();await el('extractCards').click();
  await el('cardStatus').filter({hasText:'일시적 판독 실패'}).waitFor();
  ok(await el('slides').inputValue()==='꼭 보존할 수기 문구'&&await el('refCaption').inputValue()==='게시물 본문'&&!await el('cardOK').isChecked(),width+' px failed analysis preserves user edits');
  await el('refNext').click();await el('slides').fill('');
  await ref.locator('#sourceNotes summary').click();await el('cardScenes').fill('');
  await settings();await el('refFormat').selectOption('cardnews');
  ok((await el('refSummary').innerText()).includes('캡션만')&&await el('refFormat').inputValue()==='cardnews'&&!await el('adaptOK').isChecked(),width+' px caption-only cards identify missing copy and require explicit review');
  // Public speech fallback is optional. All provider and popup traffic is intercepted.
  let speechCalls=0;
  await ref.route('**/api/reference/speech',async route=>{
   speechCalls++;
   assert.deepEqual(route.request().postDataJSON(),{url:reel,consent:true});
   if(speechCalls===3)return route.fulfill({status:429,json:{error:'무료 한도를 확인하세요.'}});
   await route.fulfill({json:{provider:'supadata',kind:'transcript',spoken:'가상 음성 문구'}});
  });
  const signInFixture=()=>ref.route('**/api/reference/link',r=>r.fulfill({status:422,json:{error:'로그인 안내',speechFallback:true}}),{times:1});
  const lookupFixture=async()=>{
   await ref.reload();
   await el('reelUrl').fill(reel+'?share=private');
  };
  await context.route('https://supadata.ai/instagram-transcript',r=>r.fulfill({contentType:'text/html',body:'<p>Local test only</p>'}));
  await ref.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copiedFixture=text}}}));
  await lookupFixture();await signInFixture();await el('loadReel').click();await el('speechSite').waitFor();
  ok(!speechCalls&&await el('speechHint').isHidden()&&await fits(ref),width+' px no key offers a free web path on the failed Reel only');
  const popupSpeech=context.waitForEvent('page');
  await el('speechSite').click();
  const externalSpeech=await popupSpeech;
  await externalSpeech.waitForURL('https://supadata.ai/instagram-transcript');
  await externalSpeech.close();
  ok(await ref.evaluate(()=>window.copiedFixture)===reel&&await el('spoken').isEditable()&&!await el('spoken').inputValue(),width+' px explicit link copy removes tracking and opens the original editor with no credentials');
  await el('spoken').fill('직접 넣은 대사');
  ok(await el('speechSite').isHidden()&&await fits(ref),width+' px pasted original hides extra help');
  await ref.route('**/api/reference/connections',r=>r.fulfill({json:{supadata:true}}));
  const connectedFixture=async()=>{await lookupFixture();await el('speechHint').waitFor()};
  await connectedFixture();await signInFixture();
  await ref.route('**/api/reference/speech',route=>route.fulfill({json:{provider:'supadata',kind:'transcript',spoken:'얼굴 시술 전에 발자국 주름 비용을 상담해요.'}}),{times:1});
  await el('loadReel').click();await el('spoken').waitFor();
  ok((await el('spoken').inputValue()).includes('팔자주름')&&await el('refGoal').inputValue()==='상담'&&await el('speechCompare').isVisible(),width+' px automatic speech correction and consultation goal');
  await ref.locator('#speechCompare summary').click();
  ok((await el('rawSpeech').innerText()).includes('발자국 주름')&&await fits(ref),width+' px compare with unmodified transcription');
  await el('restoreSpeech').click();
  ok((await el('spoken').inputValue()).includes('발자국 주름')&&await el('speechCompare').isHidden(),width+' px reversible correction');
  await connectedFixture();await signInFixture();await el('loadReel').click();await el('spoken').waitFor();
  ok(speechCalls===1&&await el('spoken').inputValue()==='가상 음성 문구'&&await el('refSummary').innerText().then(s=>s.includes('짧은 대사'))&&
   !await el('voice').isChecked()&&!await el('adaptOK').isChecked()&&await fits(ref),width+' px short public speech is flagged and duplicate voice charges disabled');
  await el('spoken').fill('직접 수정한 본문');await el('editSource').click();await signInFixture();await el('loadReel').click();await el('reelGuide').waitFor();
  ok(speechCalls===1&&await el('spoken').inputValue()==='직접 수정한 본문',width+' px preserve manual edits without sending again');
  const justCaption=()=>ref.route('**/api/reference/link',r=>r.fulfill({json:{kind:'caption',caption:'원본 캡션',mediaIssue:'missing'}}),{times:1});
  await connectedFixture();await justCaption();await el('loadReel').click();await el('spoken').waitFor();
  ok(speechCalls===2&&await el('spoken').inputValue()==='가상 음성 문구'&&await el('refCaption').inputValue()==='원본 캡션',width+' px independent caption and speech');
  await connectedFixture();await justCaption();await el('loadReel').click();await el('speechSite').waitFor();
  ok(speechCalls===3&&await el('refCaption').inputValue()==='원본 캡션'&&!await el('spoken').inputValue()&&
   (await el('refSummary').innerText()).includes('무료 한도')&&await fits(ref),width+' px quota failure preserves caption and direct web option without retries');
  await connectedFixture();
  await ref.route('**/api/reference/link',r=>r.fulfill({json:{kind:'transcript',spoken:'공개 자막',hasVideo:false}}),{times:1});
  await el('loadReel').click();await el('spoken').waitFor();
  ok(speechCalls===3&&await el('spoken').inputValue()==='공개 자막',width+' px free public captions win without provider traffic');
  await connectedFixture();
  await el('loadReel').click();await el('reelGuide').waitFor();
  ok(speechCalls===3,width+' px no automatic provider request after explicit refusal');
  await el('reelUrl').fill(youtube);
  ok(await el('speechHint').isHidden()&&await el('speechSite').isHidden(),width+' px changing platform clears all Reel helpers');
  await connectedFixture();
  await ref.route('**/api/reference/link',r=>r.fulfill({contentType:response.headers.get('content-type'),body:bundledBody}),{times:1});
  await el('loadReel').click();await el('spoken').waitFor({timeout:16000});
  await el('editSource').click();
  ok(speechCalls===4&&await el('preview').isVisible()&&!await el('voice').isChecked()&&
   await el('refCaption').inputValue()==='영상에 딸린 공개 캡션'&&!await el('extractOK').isChecked()&&reads===1,
   width+' px video still available for optional frame analysis, no paid extraction');
  const postURL=reel.replace('/reel/','/p/');
  await connectedFixture();await el('reelUrl').fill(postURL);await signInFixture();
  await el('loadReel').click();await el('reelGuide').waitFor();
  ok(speechCalls===4&&await el('speechSite').isHidden()&&await el('switchCards').isVisible()&&await fits(ref),
   width+' px restricted or unknown post does not send an album to a speech provider');
  await ref.route('**/api/reference/link',r=>r.fulfill({contentType:response.headers.get('content-type'),body:bundledBody}),{times:1});
  await el('loadReel').click();await el('spoken').waitFor({timeout:16000});
  ok(speechCalls===5&&await el('reelUrl').inputValue()===postURL&&await el('spoken').inputValue()==='가상 음성 문구'&&
   await el('refCaption').inputValue()==='영상에 딸린 공개 캡션'&&!await el('extractOK').isChecked(),
   width+' px playable public post uses its Reel ID for speech and preserves the original post URL');
  await ref.close();

  await back();
  await nav('schedule');
  await page.locator('[data-action="new-event"]').click();
  await field('title').fill('촬영 '+width);
  await field('clientId').selectOption({label:clientName});
  await field('type').selectOption({label:'촬영'});
  await field('date').fill(date);
  await field('shared').check();
  await save(page);
  await nav('clients');
  const clientCard=page.locator('.client-card').filter({hasText:clientName});
  await clientCard.locator('[data-action="portal"]').click();
  await page.getByText(/고객 미리보기 ·/).waitFor();
  ok(!await page.locator('a[href*="/folders/"]').count()&&await fits(page),width+' px customer preview hides all folders');
  await page.getByRole('button',{name:'관리자 화면'}).click();
  await clientCard.locator('[data-action="invite"]').click();
  await page.getByRole('button',{name:'초대 링크 만들기'}).click();
  const invite=await page.locator('#modal-form input[readonly]').inputValue();
  const noticeText=await page.locator('#modal-form').textContent();
  ok(!Object.values(profileFields).some(value=>noticeText.includes(value)),width+' px invitation copy has no internal contact details');
  ok(invite.startsWith(base+'/client#invite=')&&await page.getByRole('button',{name:'안내문 함께 복사'}).isVisible()&&await fits(page,'dialog'),width+' px customer invitation and copy are separate from preview');
  await page.locator('.dialog-foot [data-action="close-dialog"]').click();
  const customerContext=await browser.newContext({viewport:{width,height:812}});
  customerContext.setDefaultTimeout(9000);
  const customer=await customerContext.newPage();
  customer.on('pageerror',e=>errors.push(e.message));
  await customer.goto(invite);
  await customer.locator('[name=email]').fill(email);
  await customer.locator('[name=password]').fill(randomUUID());
  await customer.locator('#auth-form button').click();
  await customer.getByText('공유된 콘텐츠가 없습니다.').waitFor();
  await customer.goto(base+'/?next=plan');
  await customer.getByText('공유된 콘텐츠가 없습니다.').waitFor();
  ok(await customer.locator('#planForm').count()===0,width+' px customer planning shortcut stays in portal');
  await customer.getByRole('button',{name:'제작 일정'}).click();
  await customer.getByText('촬영 '+width,{exact:true}).waitFor();
  await page.reload();await nav('clients');
  await clientCard.locator('[data-action="invite"]').click();
  ok(await page.locator('#modal-form input[readonly]').inputValue()===base+'/client',width+' px active client gets stable login instead of a new invitation');
  await page.locator('.dialog-foot [data-action="close-dialog"]').click();
  await editProfile();
  ok(await contactMatches()&&!await field('email').isEditable()&&await field('taxInvoiceEmail').isEditable()&&await field('email').inputValue()===email,width+' px active account locks only login email, billing remains editable');
  await page.getByRole('button',{name:'취소',exact:true}).click();
  ok(!await customer.getByRole('button',{name:'자료실'}).count()&&!await customer.locator('a[href*="/folders/"]').count()&&!await customer.getByRole('button',{name:'계약 현황'}).count(),width+' px only allowed items, no folders or unshared contract');
  await nav('contents');
  await edit();
  ok(await field('type').inputValue()==='노출형',width+' px chosen draft type persists');
  await page.getByRole('button',{name:'취소',exact:true}).click();
  for(const stage of ['촬영','편집']){
   await edit();await field('stage').selectOption({label:stage});await save(page);
  }
  const historyButton=page.locator('tr').filter({hasText:title}).getByRole('button',{name:'제작 이력'});
  const dlg=page.locator('#dlg');
  const work=op=>dlg.locator('[data-work="'+op+'"]');
  const submitWork=async()=>{await dlg.locator('button[type=submit]').click();await dlg.locator('.cut-filter').waitFor()};
  await historyButton.click();
  await work('script').click();
  await field('script').fill('수정 후 대본 '+width);
  await field('memo').fill('고객 비공개');
  await submitWork();
  await dlg.locator('.compare summary').click();
  ok((await dlg.locator('.compare .plus').innerText()).includes('수정 후 대본')&&await fits(page,'dialog'),width+' px first draft comparison and history fit');
  await work('send').click();
  await field('share').check();
  await submitWork();
  await dlg.locator('.dialog-foot [data-action=close-dialog]').click();
  await customer.reload();
  await customer.getByRole('button',{name:'기획·대본 보기'}).click();
  ok((await customer.locator('#dlg').innerText()).includes('수정 후 대본')&&!(await customer.locator('body').innerText()).includes('고객 비공개')&&!await customer.locator('button[type=submit]').count(),width+' px script is read only, memo stays private');
  const externalReview=async(decision,feedback)=>{
   await historyButton.click();await work('outcome').click();
   await field('decision').selectOption(decision);await field('feedback').fill(feedback);await field('confirmed').check();await submitWork();
   await dlg.locator('.dialog-foot [data-action=close-dialog]').click();
  };
  await historyButton.click();await work('correction').click();
  ok((await dlg.locator('h2').innerText()).includes('V1.1')&&(await field('script').inputValue()).includes('수정 후 대본')&&await fits(page,'dialog'),width+' px correction dialog preserves shared text and suggests V1.1');
  await dlg.locator('.dialog-foot [data-action=close-dialog]').click();
  await externalReview('approve','대본 승인합니다');
  await page.reload();await nav('contents');
  await historyButton.click();
  await work('video').click();
  await field('url').fill('https://drive.google.com/file/d/initial-cut'+width+'/view');
  await submitWork();
  ok(await dlg.locator('[data-version="video-1"]').isVisible()&&await fits(page,'dialog'),width+' px video draft is linked before sharing');
  await dlg.locator('.dialog-foot [data-action=close-dialog]').click();
  for(const round of [1,2]){
   await edit();
   await field('stage').selectOption({label:'고객 검수'});
   await field('reviewUrl').fill('https://drive.google.com/file/d/clip'+round+'/view');
   await field('note').fill('internal only');
   await field('shared').check();await field('allow_video').check();
   await save(page);
   await customer.reload();
   await customer.getByRole('link',{name:/검수 영상/}).waitFor();
   ok(!await customer.getByRole('button',{name:'검수하기'}).count(),width+' px no review write actions for customer');
   await externalReview(round===1?'changes':'approve',round===1?'첫 화면 수정':'승인합니다');

   await page.reload();await nav('contents');
   await page.locator('tr').filter({hasText:title}).getByText(round===1?'수정 요청':'승인 완료',{exact:true}).waitFor();
  }
  ok(!await customer.getByRole('button',{name:'검수 이력'}).count()&&!(await customer.locator('body').innerText()).includes('첫 화면 수정'),width+' px private review notes hidden');
  await historyButton.click();
  await work('deliver').click();
  ok((await dlg.locator('a').getAttribute('href')).includes('/clip2/'),width+' px delivery offers only the approved cut');
  await dlg.locator('.dialog-foot [data-action=close-dialog]').click();
  await edit();
  await field('stage').selectOption({label:'납품 완료'});
  await field('final').fill('https://drive.google.com/file/d/final'+width+'/view');await field('allow_final').check();
  await field('deliveredOn').fill(date);
  await field('published').fill('https://example.test/post');
  await save(page);
  await customer.reload();
  await customer.getByRole('link',{name:/완성본/}).waitFor();
  await historyButton.click();
  await dlg.locator('[data-version="final-1"]').waitFor();
  ok((await dlg.locator('[data-version="video-2"]').innerText()).includes('첫 화면 수정')&&await dlg.locator('.cut-ok').count()===2&&await fits(page,'dialog'),width+' px final video, approved script and previous feedback in one history');
  await dlg.locator('.dialog-foot [data-action=close-dialog]').click();
  await page.goto(base+'/studio-tools#report');
  await page.locator('#insight').filter({hasText:/등록된 성과|콘텐츠·플랫폼/}).waitFor();
  ok(page.url()===base+'/reports'&&await page.locator('#metricForm').isVisible(),width+' px legacy report link opens independent reporting after authentication');
  await page.locator('#metricContent').selectOption({label:clientName+' · '+title});
  await page.locator('#metricForm [name=views]').fill(String(width));
  await page.locator('#metricForm [name=shared]').check();
  await page.locator('#metricForm button[type=submit]').click();
  await page.getByText('성과 기록을 저장했습니다.').waitFor();
  await customer.reload();await customer.getByRole('link',{name:'성과 보고서'}).click();
  await customer.locator('#reportRows').getByText(title,{exact:true}).waitFor();
  ok(await customer.locator('#reportRows tr').count()===1&&await customer.locator('#metricForm').isHidden(),width+' px delivered file and own read-only report');
  ok(customer.url()===base+'/reports'&&await customer.locator('h1').innerText()==='월간 성과 보고서'&&await customer.locator('#planForm,#reference,#metricForm').count()===0,width+' px customer report has no editing UI or script maker');
  await back();await nav('clients');
  await clientCard.locator('[data-action="access"]').click();
  await save(page);
  await customer.goto(base);
  await customer.getByText('숏폼광고대행 관리센터').waitFor();
  ok(await customer.locator('.portal-layout').count()===0,width+' px access revoked on active customer session');
  await customerContext.close();
  await page.locator('[data-action="settings"]:visible').click();
  await page.locator('[data-action="issue-recovery"]').click();
  await field('currentPassword').fill(password);
  await page.locator('#modal-form button[type=submit]').click();
  const recovery=await page.locator('#recovery-output').innerText();
  ok(await fits(page,'dialog')&&recovery.length===53,width+' px one-time code fits security dialog');
  await page.getByText('보관 완료').click();
  await page.locator('dialog').waitFor({state:'hidden'});
  await page.locator('.panel [data-action="logout"]').click();
  await page.locator('[data-action="recover-admin"]').click();
  const temp=randomUUID();
  await field('email').fill('admin@example.test');await field('code').fill(recovery);
  await field('nextPassword').fill(temp);await field('confirmPassword').fill(temp);
  await save(page);
  await page.locator('#auth-form [name=email]').fill('admin@example.test');
  await page.locator('#auth-form [name=password]').fill(temp);
  await page.locator('#auth-form button').click();
  await page.locator('[data-action="settings"]:visible').click();
  await page.locator('[data-action="change-password"]').click();
  await field('currentPassword').fill(temp);
  await field('nextPassword').fill(password);await field('confirmPassword').fill(password);
  await save(page);
  await page.getByText('숏폼광고대행 관리센터').waitFor();
  ok(await page.locator('#auth-form').isVisible(),width+' px recovery, login, password change and forced sign-out');
  assert.deepEqual(errors,[]);
  await context.close();
 }
 console.log(n+' browser checks passed. Google SDK and file responses are fixtures.');
}finally{
 await browser?.close();
 if(proc.exitCode===null&&proc.signalCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done}
 rmSync(dir,{recursive:true,force:true});
}
