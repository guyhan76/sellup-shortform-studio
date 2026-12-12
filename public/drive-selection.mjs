import { normalizeDriveLink } from '../drive-links.mjs';
export function selectedDriveLink(file,kind,id){
 if(!file||file.id!==id||!(/^[A-Za-z0-9_-]{1,200}$/).test(id)||file.trashed===true||typeof file.mimeType!=='string'||!file.mimeType)throw Error('유효한 Drive 자료가 아닙니다.');
 const folder=file.mimeType==='application/vnd.google-apps.folder';
 if((kind==='folder'&&!folder)||(['file','video'].includes(kind)&&folder)||kind==='video'&&!file.mimeType.startsWith('video/')||file.mimeType==='application/vnd.google-apps.shortcut')throw Error('선택한 자료의 종류가 맞지 않습니다.');
 const fallback=folder?`https://drive.google.com/drive/folders/${id}`:`https://drive.google.com/file/d/${id}/view`;
 // Construct canonical resource URL from verified metadata, never trust arbitrary webViewLink.
 let u=new URL(fallback);if(file.resourceKey){if(!/^[A-Za-z0-9_-]{1,200}$/.test(file.resourceKey))throw Error('자료 접근 키가 올바르지 않습니다.');u.searchParams.set('resourcekey',file.resourceKey)}
 return normalizeDriveLink(u.href,folder?'folder':'file');
}
