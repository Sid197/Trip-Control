const assert=require('node:assert/strict');const L=require('../ledger.js');
const members=['a','b','c'].map(id=>({id,name:id}));let trip={members,expenses:[{id:'e',title:'Hotel',category:'Accommodation',amount:10001,payers:[{id:'a',amount:8000},{id:'b',amount:2001}],shares:L.equal(10001,['a','b','c'])}],loans:[{id:'l',title:'Loan',from:'a',to:'c',amount:1200}],payments:[{id:'p',title:'Repayment',from:'c',to:'a',amount:400,loanId:'l'}]};
assert.deepEqual(trip.expenses[0].shares.map(x=>x.amount),[3334,3334,3333]);
let d=L.calculate(trip);assert.equal(d.total,10001);assert.equal(d.stats.a.balance,5466);assert.equal(d.stats.b.balance,-1333);assert.equal(d.stats.c.balance,-4133);assert.equal(L.remaining(trip,trip.loans[0]),800);assert.equal(Object.values(d.stats).reduce((a,b)=>a+b.balance,0),0);assert.equal(d.outstanding,5466);assert.equal(L.sum(d.settlements,x=>x.amount),5466);
for(const p of d.settlements)trip.payments.push({...p,id:'s'+p.from,title:'Settlement'});
d=L.calculate(trip);assert.equal(d.total,10001);assert.equal(d.outstanding,0);assert.equal(d.settlements.length,0);assert.ok(Object.values(d.stats).every(s=>s.balance===0));assert.equal(L.remaining(trip,trip.loans[0]),800);
const one={members,expenses:[{title:'Personal ticket',category:'Tickets',amount:12345,payers:[{id:'a',amount:12345}],shares:[{id:'b',amount:12345}]}],loans:[],payments:[]};
assert.deepEqual(L.calculate(one).settlements,[{from:'b',to:'a',amount:12345}]);
for(let i=0;i<100;i++){let amounts=Array.from({length:5},()=>Math.floor(Math.random()*50000));let b=Object.fromEntries(amounts.map((v,j)=>['x'+j,j%2?-v:v]));let total=Object.values(b).reduce((a,x)=>a+x,0);b.last=-total;for(const p of L.match(b)){b[p.from]+=p.amount;b[p.to]-=p.amount;}assert.ok(Object.values(b).every(x=>x===0))}
console.log('Ledger tests passed (custom/multi-payer split, rounding, loan, repayment, settlement, random balances).');
