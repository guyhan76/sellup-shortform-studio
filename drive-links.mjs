// Validate only identifiable Google Drive/Docs resources. Never follow URLs or
// infer file permissions; access still depends on Google Drive sharing settings.
export function normalizeDriveLink(value, expected='any') {
  if (value==null || value==='') return '';
  if(typeof value!=='string'||value.length>2048)throw Error('Invalid Drive link');
  const u=new URL(value.trim());
  if(u.protocol!=='https:'||u.username||u.password||u.port||!['drive.google.com','docs.google.com'].includes(u.hostname))throw Error('Invalid Drive host');
  const idPattern=/^[A-Za-z0-9_-]{1,200}$/;
  let id,kind,editor;
  if(u.hostname==='drive.google.com'){
    let m=u.pathname.match(/^\/(?:drive\/(?:u\/\d+\/)?)?folders\/([A-Za-z0-9_-]+)\/?$/);
    if(m){kind='folder';id=m[1]}
    else if(m=u.pathname.match(/^\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)(?:\/(?:view|edit|preview))?\/?$/)){kind='file';id=m[1]}
    else if(['/open','/uc'].includes(u.pathname)){kind='file';id=u.searchParams.get('id')}
  } else {
    const m=u.pathname.match(/^\/(document|spreadsheets|presentation|forms|drawings)\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)(?:\/(?:edit|view|preview|copy))?\/?$/);
    if(m){kind='file';editor=m[1];id=m[2]}
  }
  if(!kind||!idPattern.test(id||'')||(expected!=='any'&&kind!==expected))throw Error('Invalid Drive resource');
  const out=new URL(kind==='folder'?`https://drive.google.com/drive/folders/${id}`:editor?`https://docs.google.com/${editor}/d/${id}/edit`:`https://drive.google.com/file/d/${id}/view`);
  // Resource keys can be required for access to link-shared legacy resources.
  const key=u.searchParams.get('resourcekey');
  if(key){if(!idPattern.test(key))throw Error('Invalid resource key');out.searchParams.set('resourcekey',key)}
  return out.href;
}
