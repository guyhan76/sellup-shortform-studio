import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';

// The first two fields remain the existing salt and scrypt verifier. Updating
// the password always writes a fresh verifier without the recovery extension.
const digest=(id,expires,code)=>createHash('sha256').update(['studio-recovery-v1',id,expires,code].join(':')).digest();
export function issueRecovery(user,now=Date.now()){
 const code=randomBytes(24).toString('hex');
 const expires=now+180*86400000;
 const [salt,verifier]=user.pwd.split(':');
 const pwd=[salt,verifier,'rc1',expires,digest(user.id,expires,code).toString('hex')].join(':');
 return {pwd,expires,code:code.match(/.{8}/g).join('-').toUpperCase()};
}
export function validRecovery(user,input,now=Date.now()){
 const code=typeof input==='string'&&input.length<=100?input.replace(/[\s-]/g,'').toLowerCase():'';
 const [,,type,expires,want]=(user?.pwd||'').split(':');
 const expected=/^[a-f0-9]{64}$/.test(want||'')?Buffer.from(want,'hex'):Buffer.alloc(32);
 const matches=timingSafeEqual(expected,digest(user?.id||'',expires||'',code));
 return matches&&/^[a-f0-9]{48}$/.test(code)&&type==='rc1'&&Number(expires)>now;
}
