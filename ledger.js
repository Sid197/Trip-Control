(function(root){
 const sum=(arr,fn=x=>x)=>arr.reduce((a,x)=>a+fn(x),0);
 const cents=v=>{const x=Number(v);return Number.isFinite(x)&&x>=0&&x<=100000000&&String(v).trim()!==''?Math.round(x*100):NaN};
 function equal(amount,ids){if(!ids.length)return [];const base=Math.floor(amount/ids.length),extra=amount%ids.length;return ids.map((id,i)=>({id,amount:base+(i<extra?1:0)}))}
 function match(balance){
  const debt=Object.entries(balance).filter(([,v])=>v<0).map(([id,v])=>({id,amount:-v})).sort((a,b)=>b.amount-a.amount||a.id.localeCompare(b.id));
  const credit=Object.entries(balance).filter(([,v])=>v>0).map(([id,v])=>({id,amount:v})).sort((a,b)=>b.amount-a.amount||a.id.localeCompare(b.id));
  let i=0,j=0,out=[];while(i<debt.length&&j<credit.length){let d=debt[i],c=credit[j],amount=Math.min(d.amount,c.amount);if(amount)out.push({from:d.id,to:c.id,amount});d.amount-=amount;c.amount-=amount;if(!d.amount)i++;if(!c.amount)j++}return out;
 }
 function calculate(trip){
  const stats=Object.fromEntries(trip.members.map(m=>[m.id,{paid:0,share:0,lent:0,borrowed:0,sent:0,received:0,balance:0}]));
  const categories={}, pairs={}, detail=[];
  const pair=(from,to,amount,label,kind,id)=>{if(from===to||!amount)return;let key=JSON.stringify([from,to]);pairs[key]=(pairs[key]||0)+amount;detail.push({from,to,amount,label,kind,id})};
  for(const e of trip.expenses){
   let b=Object.fromEntries(trip.members.map(m=>[m.id,0]));categories[e.category]=(categories[e.category]||0)+e.amount;
   for(const p of e.payers){stats[p.id].paid+=p.amount;b[p.id]+=p.amount}
   for(const s of e.shares){stats[s.id].share+=s.amount;b[s.id]-=s.amount}
   for(const p of match(b))pair(p.from,p.to,p.amount,e.title,'expense',e.id);
  }
  for(const l of trip.loans){stats[l.from].lent+=l.amount;stats[l.to].borrowed+=l.amount;pair(l.to,l.from,l.amount,l.title,'loan',l.id)}
  for(const p of trip.payments){stats[p.from].sent+=p.amount;stats[p.to].received+=p.amount;pair(p.to,p.from,p.amount,p.title,p.loanId?'repayment':'payment',p.id)}
  for(const s of Object.values(stats))s.balance=s.paid-s.share+s.lent-s.borrowed+s.sent-s.received;
  let direct=[];for(const [key,amount] of Object.entries(pairs)){const [from,to]=JSON.parse(key);let net=amount-(pairs[JSON.stringify([to,from])]||0);if(net>0)direct.push({from,to,amount:net})}
  let balance=Object.fromEntries(Object.entries(stats).map(([id,s])=>[id,s.balance]));
  return {stats,categories,direct,detail,settlements:match(balance),total:sum(trip.expenses,e=>e.amount),outstanding:sum(Object.values(stats).filter(x=>x.balance>0),x=>x.balance),loanTotal:sum(trip.loans,l=>l.amount)};
 }
 const remaining=(t,l)=>l.amount-sum(t.payments.filter(p=>p.loanId===l.id),p=>p.amount);
 const api={sum,cents,equal,match,calculate,remaining};if(typeof module!=='undefined')module.exports=api;else root.Ledger=api;
})(typeof window!=='undefined'?window:globalThis);
