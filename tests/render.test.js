const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const nodes=new Map(), storage=new Map();
function node(s){if(!nodes.has(s))nodes.set(s,{open:false,innerHTML:'',textContent:'',addEventListener(){},classList:{add(){},remove(){}},showModal(){this.open=true},close(){this.open=false}});return nodes.get(s)}
const ctx=vm.createContext({document:{querySelector:node,addEventListener(){},hidden:false},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},sessionStorage:{getItem:()=>null,setItem(){}},crypto:{randomUUID},setInterval(){},setTimeout(){},clearTimeout(){},console,URL,location:{href:'https://sid197.github.io/Trip-Control/'},navigator:{},addEventListener(){}});
ctx.window=ctx;
for(const f of ['config.js','ledger.js','cloud.js','app.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',f),'utf8'),ctx,{filename:f});
assert.match(node('#app').innerHTML,/Supabase not configured/);
assert.match(node('#app').innerHTML,/Goa getaway/);
for(const [p,label] of [['expenses','Expenses'],['loans','Loans'],['settlements','Settlement'],['members','Travelers'],['trips','Trips &amp; data'],['sharing','Share trip']]){
 vm.runInContext("page="+JSON.stringify(p)+";render()",ctx);
 assert.match(node('#app').innerHTML,new RegExp(label,'i'));
}
vm.runInContext("page='overview';render();Cloud.onAction('signin',null,trip())",ctx);
assert.match(node('#modal-content').innerHTML,/Connect Supabase/);
assert.ok(JSON.parse(storage.get('trip-control-v1')).trips.length);
console.log('App script and render smoke tests passed (simulated DOM, not a real browser).');
