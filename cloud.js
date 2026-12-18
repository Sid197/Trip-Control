'use strict';
// Only server-confirmed trip records are considered synchronized.
const Cloud=(()=>{
 const rememberedActive=(()=>{try{return sessionStorage.getItem('trip-control-active')}catch{return null}})();
 const map=new Map();let account=null,phase='connecting',busy=false,fetching=false,initialized=false,sdk=null,session=null,channel=null,epoch=0,recoveryPending=false,configError='';
 const keyFor=(kind,id)=>kind+':'+id;
 const copy=x=>JSON.parse(JSON.stringify(x));
 const meta=t=>t?map.get(typeof t==='string'?t:t.id):undefined;
 const canManage=t=>!meta(t)||meta(t).role==='owner';
 const canEdit=(t,kind,id)=>!meta(t)||meta(t).role==='owner'||meta(t).records?.[keyFor(kind,id)]?.canEdit===true;
 const recorder=(t,kind,id)=>meta(t)?.records?.[keyFor(kind,id)]?.by||'';
 const member=t=>meta(t)?.memberId||null;
 const status=()=>phase;
 const appUrl=()=>new URL('.',location.href).href;
 function getConfig(){
   const cfg=window.TRIP_CONTROL_CONFIG||{},url=String(cfg.supabaseUrl||'').trim(),key=String(cfg.supabasePublishableKey||'').trim();
   if(!url||!key)throw Error('Configure your Supabase Project URL and publishable key in config.js.');
   let parsed;try{parsed=new URL(url)}catch{throw Error('Enter a valid Supabase Project URL.')}
   if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.pathname!=='/'||parsed.search||parsed.hash)throw Error('Use the HTTPS Supabase Project URL, without a path or credentials.');
   if(!key.startsWith('sb_publishable_')){
     try{const encoded=key.split('.')[1];const role=JSON.parse(atob(encoded.replace(/-/g,'+').replace(/_/g,'/'))).role;if(role!=='anon')throw Error('invalid')}
     catch{throw Error('Use the publishable or legacy anon key. Never use a secret or service_role key.')}
   }
   return {url:parsed.origin,key,script:cfg.supabaseSdkUrl||'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js'};
 }
 function loadSdk(url){return new Promise((resolve,reject)=>{if(window.supabase?.createClient)return resolve();const script=document.createElement('script');script.src=url;script.async=true;script.onload=()=>window.supabase?.createClient?resolve():reject(Error('Supabase SDK could not initialize.'));script.onerror=()=>reject(Error('Could not load Supabase SDK. Check Internet access.'));document.head.appendChild(script)})}
 function apiOperation(path,method,data={}){
   if(path==='/bootstrap'&&method==='GET')return {op:'bootstrap',payload:{}};
   if(path==='/trips'&&method==='POST')return {op:'create',payload:data};
   const match=/^\/trips\/([A-Za-z0-9_-]{1,100})(?:\/(invite|revoke|account))?$/.exec(path);
   if(!match)throw Error('Unknown trip action.');
   const [,id,sub]=match;
   const op=sub?(sub==='account'?'link':sub):({GET:'get',PUT:'save',DELETE:'delete'})[method];
   if(!op)throw Error('Unknown trip operation.');
   return {op,payload:{...data,id}};
 }
 async function req(path,method='GET',data){
   if(!sdk||!session){let e=new Error('Sign in to use shared trips.');e.status=401;throw e}
   const requestEpoch=epoch;
   const {data:result,error,status}=await sdk.rpc('trip_control',apiOperation(path,method,data));
   if(requestEpoch!==epoch){const e=new Error('Account changed. Sign in again.');e.status=401;throw e}
   if(error){const e=new Error(error.message||'Request failed.');e.status=/^PT[0-9]{3}$/.test(error.code||'')?Number(error.code.slice(2)):status||500;throw e}
   return result;
 }
 function clearShared(){
   epoch++;account=null;initialized=false;V2.clearAdmin();for(const id of [...map.keys()])remove(id);storeLocal();
 }
 function stopRealtime(){if(channel&&sdk){sdk.removeChannel(channel);channel=null}}
 function ensureRealtime(){
   if(!sdk||!session||channel)return;
   try{channel=sdk.channel('trip-control-revisions').on('postgres_changes',{event:'INSERT',schema:'public',table:'trip_control_updates'},()=>refresh()).on('postgres_changes',{event:'UPDATE',schema:'public',table:'trip_control_updates'},()=>refresh()).subscribe()}
   catch{channel=null}
 }
 async function connect(){
   let cfg;
   try{cfg=getConfig()}catch(e){configError=e.message;phase='unconfigured';render();return}
   phase='connecting';render();
   try{
     await loadSdk(cfg.script);
     sdk=window.supabase.createClient(cfg.url,cfg.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
     sdk.auth.onAuthStateChange((event,next)=>{
       const previous=session?.user?.id;session=next;
       if(event==='SIGNED_OUT'||(previous&&previous!==next?.user?.id)){clearShared();stopRealtime();close();phase=next?'connecting':'signed-out';}
       if(event==='PASSWORD_RECOVERY'){recoveryPending=true;setTimeout(()=>{if(recoveryPending)showPasswordUpdate()},0);return;}
       if(event==='SIGNED_OUT'){setTimeout(()=>{render();toast('Signed out of shared trips.')},0);return}
       if(event==='SIGNED_IN'||event==='INITIAL_SESSION'||event==='USER_UPDATED'){
         setTimeout(()=>{if(session&&!recoveryPending){ensureRealtime();refresh(true,true)}else if(!session){phase='signed-out';render()}},0);
       }
     });
     const {data,error}=await sdk.auth.getSession();if(error)throw error;
     session=data.session;
     if(session&&!recoveryPending){ensureRealtime();await refresh(true,true)}else if(!session){phase='signed-out';render()}
   }catch(e){phase='offline';configError=e.message||'Unable to connect to Supabase.';render()}
 }
 function authModal(mode='signin'){
   if(!sdk){modal('Connect Supabase','<p>'+esc(configError||'Set the project URL and publishable key in config.js.')+'</p><p class="small muted" style="margin-top:12px">See README.md for setup steps. You may continue using local trips.</p>');return;}
   const reset=mode==='reset',signup=mode==='signup';
   modal(reset?'Reset password':signup?'Create account':'Sign in to Trip Control',
     '<p class="explain">Use the exact email address approved by your trip organizer. Email verification is required for access.</p><div class="form-grid">'+
     field('Email','login-email','email','','required autocomplete="email" maxlength="254"',true)+
     (reset?'':field('Password','login-password','password','','required minlength="8" autocomplete="'+(signup?'new-password':'current-password')+'"',true))+
     '</div><div class="actions" style="margin-top:12px">'+(reset?btn('Back to sign in','cloud:signin','btn sm ghost'):signup?btn('Already have an account? Sign in','cloud:signin','btn sm ghost'):btn('Create account','cloud:signup','btn sm ghost')+btn('Forgot password','cloud:reset','btn sm ghost'))+'</div>',
     async fd=>{
       if(!start())return;
       try{
         const email=textVal(fd,'login-email'),password=String(fd.get('login-password')||'');
         if(reset){const {error}=await sdk.auth.resetPasswordForEmail(email,{redirectTo:appUrl()});if(error)throw error;close();toast('If the account exists, check your email for a reset link.');return;}
         const response=signup?await sdk.auth.signUp({email,password,options:{emailRedirectTo:appUrl()}}):await sdk.auth.signInWithPassword({email,password});
         if(response.error)throw response.error;session=response.data?.session||null;close();
         if(!session){phase='signed-out';render();toast('Check your email to verify the account, then sign in.');}
         else{phase='connecting';render();toast('Signed in. Loading shared trips.');}
       }catch(e){modalError(e)}finally{end();if(session){ensureRealtime();refresh(true,true)}}
     },reset?'Send reset link':signup?'Create account':'Sign in');
 }
 function showPasswordUpdate(){
   modal('Choose a new password',field('New password','new-password','password','','required minlength="8" autocomplete="new-password"',true),async fd=>{
     if(!start())return;
     try{const {error}=await sdk.auth.updateUser({password:String(fd.get('new-password')||'')});if(error)throw error;recoveryPending=false;close();toast('Password updated.');}
     catch(e){modalError(e)}finally{end();if(!recoveryPending)refresh(true,true)}
   },'Update password');
 }
 async function signout(){
   if(!sdk||!start())return;
   try{const {error}=await sdk.auth.signOut();if(error)throw error;session=null;clearShared();stopRealtime();phase='signed-out';close();render();toast('Signed out. Local trips remain on this device.')}
   catch(e){toast(e.message)}finally{end()}
 }
 function install(record){map.set(record.trip.id,copy(record));const idx=state.trips.findIndex(t=>t.id===record.trip.id);if(idx!==-1)state.trips[idx]=copy(record.trip);else state.trips.unshift(copy(record.trip));}
 function storeLocal(){persist();}
 function remove(id){map.delete(id);state.trips=state.trips.filter(t=>t.id!==id);if(state.active===id)state.active=state.trips[0]?.id||null}
 function update(data){
  const ids=new Set(data.trips.map(r=>r.trip.id));let change=!initialized||account?.email!==data.account?.email||account?.canCreate!==data.account?.canCreate||data.trips.length!==map.size||phase!=='ready';
  for(const id of [...map.keys()])if(!ids.has(id)){remove(id);change=true}
  for(const r of data.trips){if(account?.email!==data.account?.email||meta(r.trip)?.revision!==r.revision||!meta(r.trip)||!state.trips.some(t=>t.id===r.trip.id)){install(r);change=true}}
  account=data.account;phase='ready';if(!initialized){
   const saved=rememberedActive;
   if(saved&&state.trips.some(t=>t.id===saved))state.active=saved;
   else if(data.trips.length&&(!trip()||trip().demo))state.active=data.trips[0].trip.id;
  }
  initialized=true;if(!state.trips.some(t=>t.id===state.active))state.active=state.trips[0]?.id||null;
  storeLocal();return change;
 }
 async function refresh(force=false,silent=false){
  if(!sdk||!session||recoveryPending||busy||fetching||(!force&&($('#modal').open||document.hidden)))return;
  const requestEpoch=epoch;fetching=true;try{const data=await req('/bootstrap');if(requestEpoch!==epoch||busy||$('#modal').open){return}const changed=update(data);if(changed)render();V2.syncIdentity();if(force&&!silent)toast('Shared trips refreshed.')}
  catch(e){
   if(requestEpoch!==epoch)return;const old=phase;phase=e.status===401?'signed-out':'offline';
   if(phase==='signed-out'){clearShared();stopRealtime();close();session=null;}
   if(old!==phase&&!$('#modal').open)render();if(force&&!silent)toast(e.message+' Try again.');
  }finally{fetching=false}
 }
 async function adminRpc(op,payload={}){
   if(!sdk||!session||phase!=='ready')throw Error('Sign in to the shared workspace first.');
   const requestEpoch=epoch;
   const {data,error}=await sdk.rpc('trip_control_admin',{op,payload});
   if(requestEpoch!==epoch)throw Error('Account changed. Sign in again.');
   if(error){const e=new Error(error.message||'Admin service request failed.');e.code=error.code;throw e}
   return data;
 }
 function init(){connect();setInterval(()=>refresh(),30000);setInterval(()=>V2.tick(),60000);window.addEventListener('focus',()=>refresh());document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});}
 function start(){if(busy)return false;busy=true;const m=$('#modal');m?.setAttribute('aria-busy','true');m?.querySelectorAll('button').forEach(b=>b.disabled=true);return true;}
 function end(){busy=false;const m=$('#modal');m?.removeAttribute('aria-busy');m?.querySelectorAll('button').forEach(b=>b.disabled=false);}
 function modalError(e){const el=$('#form-error');if(el)el.textContent=e.message;else toast(e.message)}
 function close(){if($('#modal').open)$('#modal').close()}
 async function finish(msg,newId=null){
  const changed=state.trips.filter(t=>meta(t)&&JSON.stringify(t)!==JSON.stringify(meta(t).trip));
  if(!changed.length&&!newId){storeLocal();close();render();toast(msg);return}
  if(!start())return;
  try{
   if(newId){
    const t=state.trips.find(x=>x.id===newId);if(!t)throw Error('Could not find the trip.');
    if(!account?.canCreate||phase!=='ready'){storeLocal();close();render();toast('Trip saved on this device. Only approved organizers can create shared trips.');return}
    const record=await req('/trips','POST',{trip:t,ownerMemberId:null});install(record);page='sharing';
   }else{
    if(changed.length!==1)throw Error('Please save one shared trip at a time.');
    const t=changed[0],m=meta(t),record=await req('/trips/'+t.id,'PUT',{trip:t,revision:m.revision});install(record);
   }
   storeLocal();close();render();toast(newId?'Shared trip created. Link your traveler and invite the group.':msg+' · Synced');
  }catch(e){
   for(const t of changed){const original=meta(t);if(original)install(original);}
   storeLocal();close();render();
   if(newId)toast('Trip saved on this device. Cloud creation not confirmed: '+e.message);
   else toast('Save not confirmed: '+e.message+' Refresh and retry if needed.');
  }finally{end();refresh(true,true)}
 }
 async function publish(t,ownerMemberId){
  if(!account?.canCreate||phase!=='ready'){modalError(new Error('Sign in with an organizer account to enable sharing.'));return}
  if(!start())return;
  try{const r=await req('/trips','POST',{trip:t,ownerMemberId});install(r);state.active=r.trip.id;page='sharing';storeLocal();close();render();toast('Shared trip created. Invite travelers by email.')}
  catch(e){modalError(e)}finally{end();refresh(true,true)}
 }
 async function editSharing(t,op,data,msg){
  const old=meta(t);if(!old||!start())return;
  try{const r=await req('/trips/'+t.id+'/'+op,'POST',{...data,revision:old.revision});install(r);storeLocal();close();render();toast(msg)}
  catch(e){modalError(e);if(e.status===409){close();toast(e.message);}}finally{end();refresh(true,true)}
 }
 async function deleteTrip(t){
  const old=meta(t);if(!old||!start())return;
  try{await req('/trips/'+t.id,'DELETE',{revision:old.revision});remove(t.id);storeLocal();page='trips';close();render();toast('Shared trip deleted.')}
  catch(e){modalError(e);if(e.status===409){close();toast(e.message);}}finally{end();refresh(true,true)}
 }
 function link(){
  const result=appUrl();
  if(navigator.clipboard?.writeText)navigator.clipboard.writeText(result).then(()=>toast('App link copied. Send it to the authorized traveler.')).catch(()=>modal('Trip Control link','<textarea readonly aria-label="Site link">'+esc(result)+'</textarea>'));
  else modal('Trip Control link','<textarea readonly aria-label="Site link">'+esc(result)+'</textarea>');
 }
 function renderStrip(t){
   const m=meta(t),ready=phase==='ready',label=m?(m.role==='owner'?'Organizer':'Traveler'):'Device only';
   const info=account?account.email+(account.canCreate?' · Organizer':(!map.size?' · Waiting for invitation':'')):phase==='connecting'?'Connecting…':phase==='signed-out'?'Sign in for shared trips':phase==='unconfigured'?'Supabase not configured · Local mode':'Shared service not connected';
   return '<div class="cloud-strip"><div class="cloud-info"><span class="cloud-indicator '+(m&&ready?'online':phase==='offline'?'offline':'')+'"></span><div><strong>'+esc(m?(ready?'Shared trip · '+label:'Shared trip · connection interrupted'):(t?.demo?'Sample trip · device only':t?'Local trip · device only':'Shared workspace'))+'</strong><span>'+esc(info)+(m&&ready?' · Live sync':'')+'</span></div></div><div class="cloud-actions">'+(phase==='unconfigured'?btn('Backend setup','cloud:signin','btn sm'):!session?btn('Sign in','cloud:signin','btn sm primary'):btn('Sign out','cloud:signout','btn sm'))+btn('Refresh','cloud:refresh','btn sm')+(t?btn(m?'Sharing':'Enable sharing','cloud:open','btn sm '+(m?'':'primary')):'')+'</div></div>';
 }
 function renderPage(t){
  const m=meta(t);
  if(!t)return head('Sharing','Create a trip before inviting travelers.','trip:new','New trip');
  if(!m)return head('Share trip','Move this trip to the shared database.')+'<div class="card section"><h2>'+esc(t.name)+'</h2><p class="muted" style="margin:10px 0 18px">Existing expenses, loans, payments and travelers will be uploaded to your private shared trip. Other travelers can access it only after you authorize their email and they sign in with a verified Supabase account.</p>'+(t.demo?'<p class="explain">This is demonstration data. Create a new trip for your real group.</p>':'')+(phase==='ready'&&account?.canCreate?btn('Enable sharing','cloud:publish','btn primary','members'):session?'<p class="small muted">Only an approved organizer can enable sharing.</p>':btn('Sign in','cloud:signin','btn primary'))+'</div>';
  let result=head('Sharing & access','Manage access and see how the shared ledger is synchronized.');
  result+='<div class="card section"><div class="section-head"><div><h2>'+esc(t.name)+'</h2><p class="small muted">Signed in as '+esc(account?.email||'')+'</p></div><span class="badge">'+esc(m.role==='owner'?'Organizer':'Traveler')+'</span></div><div class="detail-list"><span>Linked traveler</span><strong>'+esc(m.memberId?name(m.memberId,t):'Not linked')+'</strong></div><div class="detail-list"><span>Last saved</span><strong>'+esc(new Date(m.updatedAt).toLocaleString('en-IN'))+'</strong></div><div class="detail-list"><span>Access</span><strong>Private · email invited</strong></div><div class="actions" style="margin-top:15px">'+btn('Copy site link','cloud:link','btn sm')+(m.role==='owner'?btn('Link my traveler','cloud:link-me','btn sm'):'')+'</div></div>';
  if(m.role!=='owner')return result+'<div class="card section category-panel"><h2>Your permissions</h2><p class="muted" style="margin-top:8px">View the full ledger and record expenses, loans and repayments. You can edit or delete transactions that you recorded. The organizer manages the traveler list, budget and sharing.</p></div>';
  const invites=m.invitations||[], available=t.members.filter(x=>x.id!==m.memberId&&!invites.some(i=>i.memberId===x.id));
  result+='<div class="card section category-panel"><div class="section-head"><div><h2>Traveler invitations</h2><p class="small muted">Authorize each traveler using their email address.</p></div>'+btn('Invite traveler','cloud:invite','btn primary','plus')+'</div><div class="explain"><strong>Two steps:</strong> Authorize the traveler’s email here, then send them the app link. They create or sign in to their Supabase account using that exact email and verify their email address. The app does not send invitation emails automatically.</div>'+(invites.length?invites.map((i,n)=>'<div class="invite-row">'+avatar(i.memberId)+'<div><strong>'+esc(name(i.memberId,t))+'</strong><span class="small muted">'+esc(i.email)+'</span></div><span class="badge">Authorized</span>'+btn('Revoke','cloud:revoke:'+n,'btn sm danger')+'</div>').join(''):'<p class="muted small">No traveler invitations yet.</p>')+(available.length?'':'<p class="small muted" style="margin-top:12px">Add more travelers before inviting additional people.</p>')+'</div>';
  return result;
 }
 function onAction(op,id,t){
  if(op==='signin'||op==='signup'||op==='reset'){authModal(op);return}
  if(op==='signout'){signout();return}
  if(op==='refresh'){if(!sdk){connect()}else if(!session){authModal('signin')}else refresh(true);return}
  if(op==='open'){if(id&&state.trips.some(x=>x.id===id))state.active=id;page='sharing';storeLocal();render();return}
  if(op==='link'){link();return}
  if(!t){toast('Create a trip first.');return}
  const m=meta(t);
  if(op==='publish'){
   if(!account?.canCreate||phase!=='ready'){toast('Only a connected organizer can enable sharing.');return}
   if(m)return;modal('Enable private sharing','<p class="explain">Your trip and all its transactions will be uploaded. Only your account and email addresses you authorize can view it.</p>'+selectField('Link your traveler (optional)','owner-member',[['','Not linked'],...memberOptions(t)],'',true),fd=>publish(t,textVal(fd,'owner-member')||null),'Enable sharing');return;
  }
  if(!m||m.role!=='owner'){toast('Only the organizer can manage sharing.');return}
  if(op==='invite'){
   let avail=t.members.filter(x=>x.id!==m.memberId&&!m.invitations.some(i=>i.memberId===x.id));if(!avail.length){toast('Add an unlinked traveler first.');page='members';render();return}
   modal('Invite a traveler','<div class="form-grid">'+selectField('Traveler','invite-member',avail.map(x=>[x.id,x.name]),avail[0].id,true)+field('Traveler email address','invite-email','email','','required maxlength="254"',true)+'</div><p class="form-help" style="margin-top:12px">Only a verified account using this exact email can open the trip. Send the app link yourself after authorizing.</p>',fd=>editSharing(t,'invite',{email:textVal(fd,'invite-email'),memberId:textVal(fd,'invite-member')},'Trip access granted. Send the app link to this traveler.'),'Authorize traveler');return;
  }
  if(op==='link-me'){
   let avail=t.members.filter(x=>!m.invitations.some(i=>i.memberId===x.id));
   modal('Link your traveler',selectField('Your traveler profile','owner-member',[['','Not linked'],...avail.map(x=>[x.id,x.name])],m.memberId||'',true),fd=>editSharing(t,'account',{memberId:textVal(fd,'owner-member')||null},'Traveler link updated'),'Save link');return;
  }
  if(op==='revoke'){
   const i=m.invitations[Number(id)];if(!i)return;
   modal('Revoke trip access?','<p>'+esc(i.email)+' will no longer see this trip. Existing transactions stay in the ledger.</p>',()=>editSharing(t,'revoke',{email:i.email},'Trip access revoked'),'Revoke access');
  }
 }
 return {adminRpc,meta,canManage,canEdit,recorder,member,status,init,finish,deleteTrip,renderStrip,renderPage,onAction,isBusy:()=>busy,localTrips:()=>state.trips.filter(t=>!map.has(t.id)),refresh};
})();
