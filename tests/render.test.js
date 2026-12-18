const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const nodes=new Map(),storage=new Map();
function node(s){if(!nodes.has(s))nodes.set(s,{open:false,innerHTML:'',textContent:'',addEventListener(){},setAttribute(){},classList:{add(){},remove(){}},showModal(){this.open=true},close(){this.open=false}});return nodes.get(s)}
const document={documentElement:{dataset:{}},querySelector:node,addEventListener(){},hidden:false};
const ctx=vm.createContext({document,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},sessionStorage:{getItem:()=>null,setItem(){}},crypto:{randomUUID},setInterval(){},setTimeout(){},clearTimeout(){},console,URL,location:{href:'https://sid197.github.io/Trip-Control/'},navigator:{},addEventListener(){},scrollTo(){}});
ctx.window=ctx;
const run=s=>vm.runInContext(s,ctx);
(async()=>{
// Use an unconfigured local stub, not the deployed application's keys.
run("window.TRIP_CONTROL_CONFIG={supabaseUrl:'',supabasePublishableKey:''}");
for(const f of ['ledger.js','cloud.js','v2.js','app.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',f),'utf8'),ctx,{filename:f});
assert.match(node('#app').innerHTML,/Supabase not configured/);
assert.match(node('#app').innerHTML,/Goa getaway/);
assert.ok(!node('#app').innerHTML.includes('nav:admin'));
assert.match(node('#app').innerHTML,/v2:appearance/);
assert.match(node('#app').innerHTML,/v2:report/);
for(const [p,label] of [['expenses','Expenses'],['loans','Loans'],['settlements','Settlement'],['members','Travelers'],['trips','Trips &amp; data'],['sharing','Share trip']]){
 run("page="+JSON.stringify(p)+";render()");assert.match(node('#app').innerHTML,new RegExp(label,'i'));
}
run("page='overview';render();V2.onAction('appearance',null,trip())");
assert.match(node('#modal-content').innerHTML,/Royal purple/);
run("V2.onAction('mode','dark',trip());V2.onAction('palette','purple',trip())");
assert.equal(document.documentElement.dataset.mode,'dark');assert.equal(document.documentElement.dataset.palette,'purple');
assert.deepEqual(JSON.parse(storage.get('trip-control-appearance')),{mode:'dark',palette:'purple'});
run("V2.onAction('report',null,trip())");
assert.match(node('#modal-content').innerHTML,/WhatsApp/);assert.match(node('#modal-content').innerHTML,/SUGGESTED PAYMENTS/);
const report=run('V2.makeReport(trip())');
assert.match(report.summary,/27,200/);assert.match(report.summary,/11,300/);assert.match(report.full,/Hotel booking/);
run("$('#modal').close();Cloud.status=()=> 'ready';Cloud.adminRpc=async op=>op==='status'?{isAdmin:true}:{metrics:{registered:3,verified:2,active:1,signedInEver:2,organizers:1,trips:1,databaseBytes:10485760,suspended:0},users:[{id:'test',email:'traveler@example.invalid',verified:true,admin:false,self:false,organizer:false,suspended:false}],matched:1,offset:0,asOf:new Date().toISOString()}");
await run('V2.syncIdentity(true)');
assert.match(node('#app').innerHTML,/nav:admin/);
run('V2.openAdmin()');await new Promise(resolve=>setImmediate(resolve));
assert.match(node('#app').innerHTML,/Admin control/);assert.match(node('#app').innerHTML,/Active in last 5 min/);assert.match(node('#app').innerHTML,/traveler@example.invalid/);
run("V2.clearAdmin();render()");assert.ok(!node('#app').innerHTML.includes('traveler@example.invalid'));assert.ok(!node('#app').innerHTML.includes('nav:admin'));
assert.ok(JSON.parse(storage.get('trip-control-v1')).trips.length);
console.log('V2 render, theme, report calculations, mock admin visibility and cleanup passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
