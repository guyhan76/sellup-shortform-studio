// Only immutable, public branding assets. No arbitrary filesystem access or API caching.
import {readFileSync} from 'node:fs';
const files=new Map([
 ['/brand/sellup-logo.png',['./public/brand/sellup-logo.png','image/png']],
 ['/brand/icon-192.png',['./public/brand/icon-192.png','image/png']],
 ['/brand/icon-512.png',['./public/brand/icon-512.png','image/png']],
 ['/manifest.webmanifest',['./public/manifest.webmanifest','application/manifest+json; charset=utf-8']]
].map(([url,[file,type]])=>[url,{type,body:readFileSync(new URL(file,import.meta.url))}]));
export function serveBrand(req,res,path){
 if(req.method!=='GET'&&req.method!=='HEAD')return false;
 const asset=files.get(path);if(!asset)return false;
 res.writeHead(200,{'Content-Type':asset.type,'Content-Length':asset.body.length,'Cache-Control':'public, max-age=300, must-revalidate','X-Content-Type-Options':'nosniff'});
 res.end(req.method==='HEAD'?undefined:asset.body);return true;
}
