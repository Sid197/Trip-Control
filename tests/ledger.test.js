const assert = require('node:assert/strict');
const L = require('../ledger.js');
const trip = {
 members: [{id:'a'},{id:'b'},{id:'c'}],
 expenses: [
  {id:'e1',title:'Hotel',category:'Accommodation',amount:90000,payers:[{id:'a',amount:90000}],shares:L.equal(90000,['a','b','c'])},
  {id:'e2',title:'Taxi',category:'Transport',amount:6000,payers:[{id:'b',amount:4000},{id:'c',amount:2000}],shares:[{id:'a',amount:6000}]}
 ],
 loans:[{id:'l1',title:'Cash',from:'a',to:'b',amount:10000}],
 payments:[{id:'p1',title:'Repayment',from:'b',to:'a',amount:2500,loanId:'l1'}]
};
const r = L.calculate(trip);
assert.equal(r.total,96000);
assert.equal(r.loanTotal,10000);
assert.equal(L.remaining(trip,trip.loans[0]),7500);
assert.equal(r.stats.a.balance,61500);
assert.equal(r.stats.b.balance,-33500);
assert.equal(r.stats.c.balance,-28000);
assert.equal(Object.values(r.stats).reduce((s,m)=>s+m.balance,0),0);
assert.deepEqual(r.settlements,[{from:'b',to:'a',amount:33500},{from:'c',to:'a',amount:28000}]);
assert.equal(r.outstanding,61500);
assert.deepEqual(L.equal(100,['a','b','c']),[{id:'a',amount:34},{id:'b',amount:33},{id:'c',amount:33}]);
assert.equal(L.cents('12.34'),1234);
assert.ok(Number.isNaN(L.cents('-3')));
assert.deepEqual(L.match({a:0,b:0}),[]);
console.log('Ledger tests passed');
