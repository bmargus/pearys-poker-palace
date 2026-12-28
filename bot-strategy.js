'use strict';
const P = require('./poker');
const profiles = {
  Tex: { aggression:.17, caution:-.05, bluff:.12 },
  'Professor Chips': { aggression:.06, caution:.04, bluff:.025 },
  'Lady Luck': { aggression:.12, caution:-.025, bluff:.09 },
};
// Sample UNKNOWN cards from a fresh 52-card deck, excluding only the bot's
// own hole cards and the public board. Never use the actual deck or rivals' cards.
function equity(cards, board, opponents, random=Math.random, trials=100) {
  if (!opponents) return 1;
  const used=new Set([...cards,...board].map(c=>c.r+':'+c.s));
  const pool=Array.from({length:52},(_,i)=>({r:2+i%13,s:Math.floor(i/13)}))
    .filter(c=>!used.has(c.r+':'+c.s));
  let share=0;
  for (let i=0;i<trials;i++) {
    const sample=pool.slice(), n=5-board.length+2*opponents;
    for(let j=0;j<n;j++){
      const k=j+Math.floor(random()*(sample.length-j));
      [sample[k],sample[j]]=[sample[j],sample[k]];
    }
    const community=board.concat(sample.slice(0,5-board.length));
    const mine=P.rank(cards.concat(community));
    let ties=1, beaten=false;
    for(let j=0;j<opponents;j++){
      const start=5-board.length+j*2;
      const cmp=P.cmp(mine,P.rank(community.concat(sample.slice(start,start+2))));
      if(cmp<0){beaten=true;break}
      if(cmp===0)ties++;
    }
    if(!beaten)share+=1/ties;
  }
  return share/trials;
}
function decide(info, random=Math.random) {
  const {name,cards,board,opponents,need,pot,stack,street,bet,raise,canRaise}=info;
  const p=profiles[name]||profiles['Professor Chips'];
  const score=equity(cards,board,opponents,random);
  const cost=Math.min(stack,need);
  const odds=cost/(pot+cost||1);
  const noise=(random()-.5)*.12;
  const max=stack+street;
  const fair=1/(opponents+1);
  if(canRaise&&max>bet&&max>=bet+raise&&
      (score+noise>fair+.18-p.aggression && random()<.55 ||
       need<=raise&&random()<p.bluff)) {
    const add=Math.max(raise,Math.floor(pot*(.45+p.aggression)/10)*10);
    return {action:'raise',target:Math.min(max,bet+add)};
  }
  if(need>0&&score+noise<odds+p.caution&&random()>.08)return {action:'fold'};
  return {action:'call'};
}
module.exports={decide,equity};
