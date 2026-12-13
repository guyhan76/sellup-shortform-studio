export const kinds={business:'사업자등록증',proposal:'제안서',quote:'견적서',contract:'계약서'};
export const limit=50*1024*1024;
const imageTypes={pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',
 gif:'image/gif',heic:'image/heic',heif:'image/heif',bmp:'image/bmp',tif:'image/tiff',tiff:'image/tiff'};
const office={doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 ppt:'application/vnd.ms-powerpoint',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
 xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 hwp:'application/x-hwp',hwpx:'application/vnd.hancom.hwpx'};
const allowed=kind=>kind==='business'?imageTypes:{...imageTypes,...office};
export const accepted=kind=>Object.keys(allowed(kind)).map(k=>'.'+k).join(',');
const invalid=m=>{throw Error(m)};
export function fileInfo(kind,name,size){
 if(!Object.hasOwn(kinds,kind))invalid('서류 종류를 선택하세요.');
 if(typeof name!=='string'||!name.trim()||name.length>240||/[\\/\0-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name))invalid('파일명을 확인하세요. 최대 240자까지 가능합니다.');
 if(!Number.isSafeInteger(size)||size<=0||size>limit)invalid('파일당 50MB 이하의 비어 있지 않은 파일을 선택하세요.');
 const ext=/^.+\.([a-z0-9]+)$/i.exec(name.trim())?.[1].toLowerCase(),types=allowed(kind);
 if(!Object.hasOwn(types,ext))invalid(kind==='business'?'사업자등록증은 이미지 또는 PDF로 등록하세요.':'이미지, PDF, 한글 또는 Office 파일을 선택하세요.');
 return {ext,mime:types[ext]};
}
// Inspect the selected bytes too. The browser-provided MIME type can be blank.
export async function inspect(kind,file){
 const {ext,mime}=fileInfo(kind,file.name,file.size);
 const data=await file.arrayBuffer(),bytes=new Uint8Array(data);
 const starts=(...sig)=>sig.every((v,i)=>bytes[i]===v);
 const head=String.fromCharCode(...bytes.subarray(0,48));
 let valid=false;
 switch(ext){
  case 'pdf':valid=head.startsWith('%PDF-');break;
  case 'jpg':case 'jpeg':valid=starts(255,216,255);break;
  case 'png':valid=starts(137,80,78,71,13,10,26,10);break;
  case 'webp':valid=head.startsWith('RIFF')&&head.slice(8,12)==='WEBP';break;
  case 'gif':valid=/^GIF8[79]a/.test(head);break;
  case 'bmp':valid=head.startsWith('BM');break;
  case 'heic':case 'heif':valid=head.slice(4,8)==='ftyp'&&/(heic|heix|hevc|hevx|mif1|msf1)/.test(head.slice(8));break;
  case 'tif':case 'tiff':valid=starts(73,73,42,0)||starts(77,77,0,42);break;
  case 'doc':case 'ppt':case 'xls':case 'hwp':
   valid=starts(208,207,17,224,161,177,26,225);break;
  default:{
   const tail=new TextDecoder().decode(bytes.subarray(Math.max(0,bytes.length-1024*1024)));
   const contains={docx:'word/document.xml',pptx:'ppt/presentation.xml',xlsx:'xl/workbook.xml',hwpx:'Contents/content.hpf'};
   valid=starts(80,75,3,4)&&tail.includes(contains[ext]);
  }
 }
 if(!valid)invalid('파일 내용과 확장자가 일치하지 않습니다. 원본 파일을 확인하세요.');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('');
 return {name:file.name,size:file.size,digest,mime};
}
