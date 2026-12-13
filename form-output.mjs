import {crc32,deflateRawSync} from 'node:zlib';
import {formTypes,formSections} from './public/form-fields.mjs';

const won=n=>n.toLocaleString('ko-KR');
const join=values=>values.filter(s=>s&&s.trim()).join('  ·  ');
export function formBlocks(row,{doc:d,version,final}){
 const type=row.type,quote=type==='quote',contract=type==='contract';
 const blocks=[];
 const add=(style,text)=>{if(text&&text.trim())blocks.push({style,text})};
 add('meta',join([formTypes[type],row.no,version?'제'+version+'판':'작성 중',final?'확정본':'초안',d.day]));
 add('title',d.title||formTypes[type]);
 if(quote)add('sub','견적 유효기간   '+(d.validUntil||'미입력'));
 if(contract)add('sub','계약 기간   '+(d.start||'미입력')+'  ~  '+(d.end||'미입력'));
 const party=(label,p)=>[label,join([p.name,p.representative?'대표 '+p.representative:'',p.businessNo]),[p.address,join([p.phone,p.email])].filter(Boolean).join('\n')];
 blocks.push({style:'grid',widths:[16,39,45],rows:[['구분','상호 · 대표자 · 사업자등록번호','주소 · 연락처'],party(contract?'위탁자':'수신',d.buyer),party(contract?'수탁자':'공급자',d.seller)]});
 if(d.bill){
  const b=d.bill;
  add('head',quote?'견적 내역':'계약 금액 내역');
  add('meta','단위 원   ·   단가 부가세 '+(b.mode==='gross'?'포함':'별도'));
  blocks.push({style:'grid',widths:[22,10,10,13,15,14,16],rows:[['품명','규격','수량','단가','공급가액','부가세','합계액'],...b.items.map(i=>[i.label,i.size,won(i.quantity)+i.unit,won(i.price),won(i.supply),won(i.vat),won(i.amount)])]});
  add('total','공급가액 '+won(b.supply)+'원　 부가세 '+won(b.vat)+'원　 합계액 '+won(b.amount)+'원');
 }else if(d.pricing){
  add('head','금액 산정 전 · 입력 중인 품목');
  blocks.push({style:'grid',widths:[38,20,20,22],rows:[['품명','규격','수량','단가'],...d.pricing.items.map(i=>[i.label,i.size,i.quantity+i.unit,i.price])]});
 }
 let n=0;
 for(const [key,label] of formSections[type]){
  if(!d[key]?.trim())continue;
  n++;
  add('head',(contract?'제'+n+'조　':String(n).padStart(2,'0')+'　')+label);
  add('body',d[key]);
 }
 if(d.remarks.trim()){add('head','비고');add('body',d.remarks)}
 if(contract){
  add('head','서명 및 날인');
  add('body','계약일　　　　　　　　 년　　　 월　　　 일');
  blocks.push({style:'grid',widths:[50,50],rows:[['위탁자','수탁자'],[d.buyer,d.seller].map(p=>p.name+'\n'+(p.representative||'대표자')+'　　　 (서명 또는 인)')]});
 }
 return blocks;
}

// A deterministic, macro-free OOXML package. No embedded URLs or external resources.
function zip(parts){
 const files=[],directory=[];let pos=0;
 for(const [path,xml] of Object.entries(parts)){
  const name=Buffer.from(path),raw=Buffer.from(xml),z=deflateRawSync(raw);
  const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);
  local.writeUInt16LE(8,8);local.writeUInt16LE(33,12);local.writeUInt32LE(crc32(raw),14);
  local.writeUInt32LE(z.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(name.length,26);
  const index=Buffer.alloc(46);index.writeUInt32LE(0x02014b50);index.writeUInt16LE(20,4);
  local.copy(index,6,4,30);index.writeUInt32LE(pos,42);
  files.push(local,name,z);directory.push(index,name);pos+=local.length+name.length+z.length;
 }
 const central=Buffer.concat(directory),end=Buffer.alloc(22);
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(directory.length/2,8);end.writeUInt16LE(directory.length/2,10);
 end.writeUInt32LE(central.length,12);end.writeUInt32LE(pos,16);
 return Buffer.concat([...files,central,end]);
}
const esc=v=>String(v).toWellFormed().replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
function paragraph(t,style='body',right=false){
 const size={title:38,meta:18,head:24,sub:21,total:22,body:21,h:18,cell:17}[style];
 const color=({h:'FFFFFF',meta:'586D85',head:'185794',total:'154F8B'})[style]||'172B45';
 const props=`<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="맑은 고딕"/>${['title','head','sub','h','total'].includes(style)?'<w:b/>':''}<w:color w:val="${color}"/><w:sz w:val="${size}"/></w:rPr>`;
 const runs=esc(t).split('\n').map((v,i)=>`<w:r>${props}${i?'<w:br/>':''}<w:t xml:space="preserve">${v}</w:t></w:r>`).join('');
 return `<w:p><w:pPr>${['head','title'].includes(style)?'<w:keepNext/>':''}<w:spacing w:before="${style==='head'?260:70}" w:after="${style==='title'?220:85}" w:line="305" w:lineRule="auto"/><w:jc w:val="${right||style==='total'?'right':'left'}"/></w:pPr>${runs}</w:p>`;
}
function table(block){
 const widths=block.widths.map(x=>x*96);
 const borders=['top','left','bottom','right','insideH','insideV'].map(k=>`<w:${k} w:val="single" w:sz="5" w:color="CDDAE6"/>`).join('');
 const grid=widths.map(w=>`<w:gridCol w:w="${w}"/>`).join('');
 const rows=block.rows.map((cells,i)=>`<w:tr><w:trPr><w:cantSplit/>${i?'':'<w:tblHeader/>'}</w:trPr>${cells.map((value,j)=>`<w:tc><w:tcPr><w:tcW w:w="${widths[j]}" w:type="dxa"/><w:shd w:val="clear" w:fill="${i?'FFFFFF':'243E59'}"/><w:vAlign w:val="center"/></w:tcPr>${paragraph(value,i?'cell':'h',cells.length===7&&j>=2)}</w:tc>`).join('')}</w:tr>`).join('');
 return `<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="70" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`;
}
export function wordFile(blocks){
 const body=blocks.map(b=>b.style==='grid'?table(b):paragraph(b.text,b.style)).join('');
 return zip({
  '[Content_Types].xml':xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  '_rels/.rels':xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  'word/document.xml':xml+`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1100" w:right="1153" w:bottom="1100" w:left="1153" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`
 });
}
