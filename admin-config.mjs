// Only fixed diagnostic codes are emitted; never include environment values or lengths.
export function initialAdminCredentials(env,emailOK,passOK){
 const email=typeof env.ADMIN_EMAIL==='string'?env.ADMIN_EMAIL.trim().toLowerCase():'';
 const password=env.ADMIN_PASSWORD;
 if(!email)throw Error('ADMIN_BOOTSTRAP_EMAIL_MISSING');
 if(!emailOK(email))throw Error('ADMIN_BOOTSTRAP_EMAIL_INVALID');
 if(typeof password!=='string'||password.length===0)throw Error('ADMIN_BOOTSTRAP_PASSWORD_MISSING');
 if(password.length<12)throw Error('ADMIN_BOOTSTRAP_PASSWORD_TOO_SHORT: minimum 12 characters');
 if(password.length>200)throw Error('ADMIN_BOOTSTRAP_PASSWORD_TOO_LONG: maximum 200 characters');
 if(!passOK(password))throw Error('ADMIN_BOOTSTRAP_PASSWORD_INVALID');
 return {email,password};
}
