'use strict';
// V2 appearance, reports and app-owner admin panel.
const V2=(()=>{
 const modes=['system','light','dark'];
 const palettes={teal:['Forest teal','#136f63'],blue:['Ocean blue','#285ea8'],purple:['Royal purple','#7144ac'],rose:['Rose','#ae426b'],amber:['Amber','#986111'],slate:['Slate','#475569']};
 let preference={mode:'system',palette:'teal'};
 try{const saved=JSON.parse(localStorage.getItem('trip-control-appearance')||'null');if(saved&&modes.includes(saved.mode)&&Object.hasOwn(palettes,saved.palette))preference={mode:saved.mode,palette:saved.palette}}catch{}
 const media=typeof matchMedia==='function'?matchMedia('(prefers-color-scheme: dark)'):null;
 function applyAppearance(){
   const mode=preference.mode==='system'?(media?.matches?'dark':'light'):preference.mode;
   document.documentElement.dataset.mode=mode;
   document.documentElement.dataset.palette=preference.palette;
   document.querySelector('meta[name="theme-color"]')?.setAttribute('content',mode==='dark'?'#111a22':palettes[preference.palette][1]);
 }
 applyAppearance();media?.addEventListener?.('change',applyAppearance);
 function saveAppearance(){try{localStorage.setItem('trip-control-appearance',JSON.stringify(preference))}catch{}applyAppearance()}
 function appearance(){
  const modesHtml=modes.map(m=>'<button type="button" class="appearance-option '+(m===preference.mode?'selected':'')+'" data-action="v2:mode:'+m+'" aria-pressed="'+(m===preference.mode)+'">'+esc(({system:'System',light:'Light',dark:'Dark'})[m])+'</button>').join('');
  const colors=Object.entries(palettes).map(([key,[label,hex]])=>'<button type="button" class="palette-option '+(key===preference.palette?'selected':'')+'" data-action="v2:palette:'+key+'" aria-pressed="'+(key===preference.palette)+'"><span class="palette-dot" style="background:'+hex+'"></span><span>'+esc(label)+'</span>'+(key===preference.palette?'<span class="palette-check" aria-hidden="true">✓</span>':'')+'</button>').join('');
  modal('Appearance','<div class="appearance-section"><h3>Display mode</h3><div class="appearance-modes">'+modesHtml+'</div><p class="form-help">System follows your device’s light or dark setting.</p></div><div class="appearance-section"><h3>Color theme</h3><div class="palette-grid">'+colors+'</div><p class="form-help">Your preferences are saved on this browser.</p></div><div class="form-foot">'+btn('Done','modal:close','btn primary')+'</div>');
 }
 // Pure report builder: use the ledger as the single source of truth.
 function makeReport(t){
  const d=Ledger.calculate(t), fmt=n=>new Intl.NumberFormat(t.currency==='INR'?'en-IN':'en-US',{style:'currency',currency:t.currency,minimumFractionDigits:n%100?2:0,maximumFractionDigits:2}).format(n/100);
  const nm=id=>t.members.find(m=>m.id===id)?.name||'Unknown';
  const report=[t.name+' | Trip Control report',[t.destination,t.start&&t.end?t.start+' to '+t.end:t.start||t.end].filter(Boolean).join(' · '),'Currency: '+t.currency,'Generated: '+new Date().toLocaleString('en-IN'),'',
    'TRIP SUMMARY','Trip spend: '+fmt(d.total),'Travelers: '+t.members.length,'Expenses: '+t.expenses.length,'Budget: '+(t.budget?fmt(t.budget):'Not set'),'Outstanding net balance: '+fmt(d.outstanding),'Loans issued: '+fmt(d.loanTotal),'Payments recorded: '+fmt(Ledger.sum(t.payments,p=>p.amount)),'','TRAVELER BALANCES'];
  for(const m of t.members){const s=d.stats[m.id];report.push(m.name+': paid '+fmt(s.paid)+' | share '+fmt(s.share)+' | '+(s.balance<0?'pays ':s.balance>0?'receives ':'settled ')+fmt(Math.abs(s.balance)))}
  report.push('','SUGGESTED PAYMENTS');
  if(d.settlements.length)for(const p of d.settlements)report.push(nm(p.from)+' pays '+nm(p.to)+' '+fmt(p.amount));
  else report.push('All balances settled.');
  const remaining=t.loans.filter(l=>Ledger.remaining(t,l)>0);
  if(remaining.length){report.push('','LOAN REGISTER (unrepaid amounts; informational)');for(const l of remaining)report.push(nm(l.to)+' borrowed from '+nm(l.from)+': '+fmt(Ledger.remaining(t,l))+' remaining');report.push('Loan amounts are already included in the net suggested payments. Do not pay twice.')}
  report.push('','Amounts reflect the ledger at the time this report was generated. Record actual transfers in Trip Control.','');
  const detail=['EXPENSE DETAILS'];
  for(const e of t.expenses){detail.push(e.date+' · '+e.title+' · '+fmt(e.amount),'  Paid by: '+e.payers.map(p=>nm(p.id)+' '+fmt(p.amount)).join(', '),'  Shares: '+e.shares.map(p=>nm(p.id)+' '+fmt(p.amount)).join(', '))}
  if(!t.expenses.length)detail.push('No expenses.');
  detail.push('','PAYMENT HISTORY');
  for(const p of t.payments)detail.push(p.date+' · '+nm(p.from)+' paid '+nm(p.to)+' '+fmt(p.amount)+(p.loanId?' (loan repayment)':' (settlement)'));
  if(!t.payments.length)detail.push('No payments.');
  return {subject:t.name+' – Trip Control settlement report',summary:report.join('\n'),full:report.concat(detail).join('\n')};
 }
 let report=null,reportDetail=false;
 function reportModal(t,detail=false){
  if(!t){toast('Create a trip first.');return}
  report=makeReport(t);reportDetail=detail;
  const body=detail?report.full:report.summary;
  modal('Share group report','<div class="explain">This report contains traveler names and financial balances. Share only with your group; information sent outside Trip Control is no longer access controlled.</div><div class="appearance-modes report-modes">'+btn('Summary','v2:summary','btn '+(!detail?'primary':''))+btn('Full ledger','v2:detail','btn '+(detail?'primary':''))+'</div><textarea id="share-report" class="report-text" rows="12" readonly aria-label="Group calculation report">'+esc(body)+'</textarea><div class="report-actions">'+btn('WhatsApp','v2:whatsapp','btn primary')+btn('Email','v2:email','btn')+btn('Copy','v2:copy','btn')+btn('Download TXT','v2:download','btn','download')+btn('Print / PDF','v2:print','btn','report')+(typeof navigator.share==='function'?btn('Share file','v2:native','btn'):'')+'</div><p class="form-help">Email and WhatsApp open a draft for you to review and send. For long reports, copy, download or share a file instead.</p>');
 }
 function reportAction(op,t){
   if(op==='report'||op==='summary'||op==='detail'){reportModal(t,op==='detail');return}
   if(!report)return;
   const body=reportDetail?report.full:report.summary;
   if(op==='copy'){
    if(navigator.clipboard?.writeText)navigator.clipboard.writeText(body).then(()=>toast('Report copied to clipboard.')).catch(()=>{const el=$('#share-report');el?.focus();el?.select();toast('Select and copy the report manually.')});
    else{const el=$('#share-report');el?.focus();el?.select();toast('Select and copy the report manually.')}return;
   }
   if(op==='download'){download('trip-control-report.txt',body,'text/plain;charset=utf-8');return}
   if(op==='print'){
    const win=window.open('','_blank');
    if(!win){toast('Allow pop-ups to print, or download the report.');return}
    win.opener=null;win.document.open();win.document.write('<!doctype html><html><head><meta charset="utf-8"><title>'+esc(report.subject)+'</title><style>body{font-family:system-ui,sans-serif;margin:32px;line-height:1.45}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:13px}button{padding:10px 16px;margin-bottom:20px}@media print{button{display:none}body{margin:0}}</style></head><body><button onclick="window.print()">Print / Save as PDF</button><h1>'+esc(report.subject)+'</h1><pre>'+esc(body)+'</pre></body></html>');win.document.close();return;
   }
   if(op==='native'){
    try{const file=new File([body],'trip-control-report.txt',{type:'text/plain'});if(!navigator.canShare?.({files:[file]})){toast('File sharing is unavailable. Download or copy instead.');return}navigator.share({files:[file],title:report.subject}).catch(e=>{if(e.name!=='AbortError')toast('Share failed. Download or copy instead.')})}catch{toast('Download or copy the report instead.')}return;
   }
   const encoded=encodeURIComponent(body);
   if(encoded.length>6000){toast('Report is too long for a reliable draft link. Copy or download it instead.');return}
   if(op==='email'){location.href='mailto:?subject='+encodeURIComponent(report.subject)+'&body='+encoded;return}
   if(op==='whatsapp'){window.open('https://wa.me/?text='+encoded,'_blank','noopener,noreferrer');return}
 }

 let admin=false,roleCheck=0,checking=false,adminData=null,loading=false,adminError='',filter='',offset=0,generation=0;
 const isAdmin=()=>admin&&Cloud.status()==='ready';
 function clearAdmin(){generation++;admin=false;roleCheck=0;checking=false;adminData=null;loading=false;adminError='';filter='';offset=0;report=null;reportDetail=false;if(page==='admin')page='overview'}
 async function syncIdentity(force=false){
  if(Cloud.status()!=='ready'||checking||document.hidden||(!force&&Date.now()-roleCheck<60000))return;
  roleCheck=Date.now();checking=true;const token=generation;
  try{
   const role=await Cloud.adminRpc('status');
   if(token!==generation)return;
   const next=role?.isAdmin===true, changed=next!==admin;
   admin=next;
   if(!admin){adminData=null;adminError='';if(page==='admin')page='overview'}
   if(changed)render();
  }catch(e){if(token!==generation)return;const changed=admin;admin=false;adminData=null;if(page==='admin')page='overview';if(changed)render()}
  finally{if(token===generation)checking=false}
 }
 const integer=n=>Number(n||0).toLocaleString('en-IN');
 const dateTime=v=>v?new Date(v).toLocaleString('en-IN'):'Never';
 const mb=v=>(Number(v||0)/1048576).toLocaleString('en-IN',{maximumFractionDigits:1})+' MB';
 async function fetchAdmin(){
   if(!isAdmin()||loading)return;
   loading=true;adminError='';const token=generation;if(page==='admin')render();
   try{const next=await Cloud.adminRpc('list',{search:filter,offset});if(token!==generation||!isAdmin())return;adminData=next;}
   catch(e){if(token===generation){adminData=null;adminError=e.message||'Unable to load admin data.';}}
   finally{if(token===generation){loading=false;if(page==='admin')render()}}
 }
 function openAdmin(){
   if(!isAdmin()){toast('Administrator access is required.');return}
   page='admin';offset=0;filter='';render();window.scrollTo(0,0);fetchAdmin();
 }
 function renderAdmin(){
   if(!isAdmin())return '';
   const heading='<div class="page-head"><div><h1>Admin control</h1><p class="muted">Manage accounts and monitor your shared workspace.</p></div><div class="actions">'+btn('Refresh','v2:admin-refresh','btn','check')+'</div></div>';
   if(!adminData)return heading+'<div class="card section"><p class="'+(adminError?'error':'muted')+'">'+esc(adminError||'Loading account statistics…')+'</p></div>';
   const m=adminData.metrics,users=adminData.users||[],count=adminData.matched||0;
   const metrics='<div class="stats admin-stats">'+stat('Registered users',integer(m.registered),'All Supabase app accounts','members')+stat('Active in last 5 min',integer(m.active),'Estimated, unique accounts','check')+stat('Verified accounts',integer(m.verified),integer(m.signedInEver)+' have signed in','members')+stat('Shared trips',integer(m.trips),integer(m.organizers)+' organizers','trips')+'</div>';
   const storage='<div class="card section admin-storage"><div><h2>Database size</h2><p class="small muted">PostgreSQL estimated size; billing totals may differ.</p></div><div class="admin-size"><strong class="amount">'+esc(mb(m.databaseBytes))+'</strong><span class="small muted">'+integer(m.suspended)+' suspended</span></div></div>';
   const rows=users.map(u=>'<tr><td class="wrap"><strong>'+esc(u.email||'No email')+'</strong><div class="small muted">Joined '+esc(dateTime(u.registeredAt))+(u.self?' · You':'')+'</div></td><td><span class="badge '+(u.suspended?'warn':'')+'">'+(u.suspended?'Suspended':!u.verified?'Unverified':u.active?'Active recently':'Inactive')+'</span><div class="small muted">'+(u.admin?'Admin':u.organizer?'Organizer':'Traveler')+'</div></td><td>'+esc(dateTime(u.lastSignIn))+'<div class="small muted">Seen: '+esc(dateTime(u.lastSeen))+'</div></td><td><div class="row-actions admin-row-actions">'+(u.admin||u.self?'<span class="small muted">Protected</span>':btn(u.suspended?'Restore access':'Suspend','v2:'+(u.suspended?'resume':'suspend')+':'+u.id,'btn sm '+(u.suspended?'':'danger'))+btn(u.organizer?'Revoke creator':'Allow creator','v2:creator:'+u.id,'btn sm'))+'</div></td></tr>').join('');
   return heading+metrics+storage+'<div class="card section category-panel"><div class="section-head"><div><h2>User directory</h2><p class="small muted">Last updated '+esc(dateTime(adminData.asOf))+'</p></div><span class="badge">'+integer(count)+' accounts</span></div><p class="explain">Recently active means the signed-in app was visible and contacted the server within five minutes. It is not an exact count of open login sessions. Suspending blocks shared trip access; existing ledger records are retained.</p><div class="admin-search"><input id="admin-search" type="search" placeholder="Search by email" aria-label="Search users by email" maxlength="254" value="'+esc(filter)+'">'+btn('Search','v2:admin-search','btn primary')+btn('Clear','v2:admin-clear','btn')+'</div>'+(rows?'<div class="table-wrap admin-table"><table><thead><tr><th>Account</th><th>Status / role</th><th>Activity</th><th>Controls</th></tr></thead><tbody>'+rows+'</tbody></table></div>':'<p class="muted small">No matching accounts.</p>')+'<div class="admin-pager"><span class="muted small">'+(count?integer(offset+1)+'–'+integer(Math.min(offset+50,count))+' of '+integer(count):'0 accounts')+'</span><div class="actions">'+(offset>0?btn('Previous','v2:admin-prev','btn sm'):'')+(offset+50<count?btn('Next','v2:admin-next','btn sm'):'')+'</div></div></div>';
 }
 function adminAction(op,id){
  if(!isAdmin()){toast('Administrator access is required.');return}
  if(loading)return;
  if(op==='admin-refresh'){fetchAdmin();return}
  if(op==='admin-search'||op==='admin-clear'){filter=op==='admin-clear'?'':String($('#admin-search')?.value||'').trim();offset=0;fetchAdmin();return}
  if(op==='admin-next'||op==='admin-prev'){offset=Math.max(0,offset+(op==='admin-next'?50:-50));fetchAdmin();return}
  const user=adminData?.users?.find(u=>u.id===id);
  if(!user||user.admin||user.self)return;
  const creator=op==='creator',allowed=!user.organizer;
  const title=creator?(allowed?'Allow trip creation?':'Revoke trip creation?'):op==='suspend'?'Suspend shared access?':'Restore shared access?';
  const help=creator?(allowed?'This account will be allowed to create shared trips.':'This account can no longer create new shared trips; existing trip permissions remain.'):op==='suspend'?'This account will lose access to shared trips, but their records will stay in the ledger.':'This account will regain shared access only to trips it owns or is invited to.';
  modal(title,'<p><strong>'+esc(user.email)+'</strong></p><p class="muted" style="margin-top:10px">'+esc(help)+'</p>',async ()=>{
   const submit=$('#modal-form button[type="submit"]');if(submit?.disabled)return;if(submit)submit.disabled=true;
   const token=generation;
   try{await Cloud.adminRpc(creator?'organizer':op,{id:user.id,...(creator?{allowed}:{})});if(token!==generation||!isAdmin())return;$('#modal').close();toast('Account updated.');fetchAdmin()}
   catch(e){if(token===generation){const error=$('#form-error');if(error)error.textContent=e.message;else toast(e.message)}}
   finally{if(submit)submit.disabled=false}
  },'Confirm');
 }
 async function tick(){
   await syncIdentity();
   if(isAdmin()&&page==='admin'&&!document.hidden&&!$('#modal').open&&document.activeElement?.id!=='admin-search')fetchAdmin();
 }
 function onAction(op,id,t){
  if(op==='appearance'){appearance();return}
  if(op==='mode'&&modes.includes(id)){preference.mode=id;saveAppearance();appearance();return}
  if(op==='palette'&&Object.hasOwn(palettes,id)){preference.palette=id;saveAppearance();appearance();return}
  if(['report','summary','detail','whatsapp','email','copy','download','print','native'].includes(op)){reportAction(op,t);return}
  if(op.startsWith('admin-')||['suspend','resume','creator'].includes(op))adminAction(op,id);
 }
 return {isAdmin,clearAdmin,syncIdentity,tick,openAdmin,renderAdmin,onAction,makeReport};
})();
