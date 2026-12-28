const express=require('express'),http=require('http'),{Server}=require('socket.io'),crypto=require('crypto'),P=require('./poker'),{decide}=require('./bot-strategy'),{createTalk}=require('./table-talk'),{dealerLine}=require('./dealer-talk');const app=express(),server=http.createServer(app),io=new Server(server);app.use(express.static('public'));const rooms=new Map();let familyRoom=null;const disconnectGrace=Number(process.env.POKER_DISCONNECT_MS)||90000;
const talk=createTalk({send:(r,comment)=>{for(const p of r.players)if(p.socket)io.to(p.socket).emit('tableTalk',comment)}});
function talkState(r){for(const p of r.players)if(p.socket)io.to(p.socket).emit('talkState',talk.snapshot(r))}
const token=()=>crypto.randomBytes(16).toString('hex');const say=(r,t)=>{r.message=t;r.seq++;};const live=r=>r.players.filter(p=>!p.fold);const active=r=>live(r).filter(p=>p.stack>0);const next=(r,i,fn)=>{for(let k=1;k<=r.players.length;k++){let j=(i+k)%r.players.length;if(fn(r.players[j]))return j}return -1};
function view(r,p){let turn=r.players[r.turn],need=Math.max(0,r.bet-p.street);return{code:r.code,family:r===familyRoom,hostName:r.players.find(q=>q.id===r.host)?.name,host:p.id===r.host,me:p.id,phase:r.phase,board:r.board,pot:r.phase==='showdown'?r.finalPot:r.players.reduce((s,p)=>s+p.total,0),payouts:r.payouts||[],winningCards:r.winningCards||[],turn:turn?.id,message:r.message,seq:r.seq,hand:r.hand,need,min:r.bet+r.raise,max:p.stack+p.street,canRaise:!p.acted||r.bet-p.lastBet>=r.raise,help:p.cards.length?P.label([...p.cards,...r.board]):'',players:r.players.map(q=>({id:q.id,name:q.name,stack:q.stack,street:q.street,fold:q.fold,bot:q.bot,online:!!q.socket||q.bot,departed:!!q.departed,dealer:r.players[r.dealer]===q,cards:q===p||r.phase==='showdown'&&!q.fold?q.cards:[],count:q.cards.length,wins:q.wins,net:q.stack-q.buyins})),result:r.result,talk:talk.snapshot(r)}}
// Allow enough time for a typical spoken announcement when at least one
// connected player has voice enabled. This is a bounded estimate: muted
// tables stay fast and no client speech callback can block the game.
function botDelay(r){
  if(!r.players.some(p=>!p.bot&&p.socket&&p.voicePreference))return 900;
  const words=String(r.message||'').trim().split(/\s+/).filter(Boolean).length;
  return Math.min(5200,Math.max(1650,550+words*390));
}
function emit(r){for(let p of r.players)if(p.socket)io.to(p.socket).emit('state',view(r,p));clearTimeout(r.timer);let p=r.players[r.turn];if(r.phase==='play'&&p?.bot)r.timer=setTimeout(()=>{if(r.phase!=='play'||r.players[r.turn]!==p)return;
const choice=decide({name:p.name,cards:p.cards,board:r.board,opponents:live(r).length-1,need:Math.max(0,r.bet-p.street),pot:r.players.reduce((s,q)=>s+q.total,0),stack:p.stack,street:p.street,bet:r.bet,raise:r.raise,canRaise:active(r).length>=2&&(!p.acted||r.bet-p.lastBet>=r.raise)});
act(r,p,choice.action,choice.target)},botDelay(r))}
function pay(p,n){n=Math.min(n,p.stack);p.stack-=n;p.street+=n;p.total+=n}
function finish(r){let l=live(r),result;if(l.length===1){let amount=r.players.reduce((s,p)=>s+p.total,0);result={awards:{[l[0].id]:amount},details:[`${l[0].name} wins ${amount} uncontested`]}}else result=P.settle(r.players,r.board,r.dealer);r.finalPot=r.players.reduce((s,p)=>s+p.total,0);r.payouts=r.players.map(p=>({id:p.id,name:p.name,amount:result.awards[p.id]||0,net:(result.awards[p.id]||0)-p.total}));r.winningCards=l.length>1?l.filter(p=>result.awards[p.id]>0).map(p=>({id:p.id,cards:P.bestFive([...p.cards,...r.board]),label:P.label([...p.cards,...r.board])})):[];for(let p of r.players){let n=result.awards[p.id]||0;p.stack+=n;if(n>0&&!p.fold)p.wins++;p.total=0;p.street=0}r.phase='showdown';r.turn=-1;r.result=r.payouts.filter(p=>p.amount>0).map(p=>`${p.name} ${l.some(q=>q.id===p.id)?'wins':'receives'} ${p.amount} chips`).join(' • ');say(r,dealerLine(r,r.result+'.',l.length===1?'uncontested':'showdown'));const event=talk.remember(r);emit(r);void talk.consider(r,event)}
function advance(r,from){if(live(r).length===1)return finish(r);let pending=p=>!p.fold&&p.stack>0&&(!p.acted||p.street<r.bet);let a=active(r);if(a.length===1&&a[0].street>=r.bet) a=[];let j=a.length?next(r,from,pending):-1;if(j>=0){r.turn=j;return emit(r)}if(r.board.length===5)return finish(r);for(let p of r.players){p.street=0;p.acted=false;p.lastBet=0}r.bet=0;r.raise=20;r.deck.pop();let n=r.board.length?1:3;while(n--)r.board.push(r.deck.pop());say(r,r.board.length===3?'The flop, gentlemen.':r.board.length===4?'The turn.':'The river.');if(active(r).length<=1)return advance(r,r.dealer);r.turn=next(r,r.dealer,p=>!p.fold&&p.stack>0);emit(r)}
function act(r,p,action,target){if(r.phase!=='play'||r.players[r.turn]!==p)return;let need=r.bet-p.street;if(action==='fold'){p.fold=true;say(r,dealerLine(r,`${p.name} folds.`,'fold'))}else if(action==='call'){pay(p,need);say(r,`${p.name} ${need?'calls':'checks'}.`)}else if(action==='raise'){target=Number(target);let max=p.stack+p.street;if(!Number.isSafeInteger(target)||target<=r.bet||target>max||(target<r.bet+r.raise&&target!==max)||(p.acted&&r.bet-p.lastBet<r.raise)||active(r).length<2)return;let diff=target-r.bet;pay(p,target-p.street);r.bet=target;if(diff>=r.raise){r.raise=diff;for(let q of r.players)if(q!==p)q.acted=false}say(r,dealerLine(r,`${p.name} ${p.stack===0?'goes all in':'raises to '+target}!`,p.stack===0?'allin':diff>=Math.max(60,Math.ceil(r.players.reduce((sum,q)=>sum+q.total,0)*.15))?'raise':null))}else return;const event=talk.action(r,p,action==='raise'&&!p.stack?'all-in':action,action==='raise'?target:action==='call'?need:0);
p.acted=true;p.lastBet=r.bet;advance(r,r.turn);
if(action==='raise'&&r.phase==='play')void talk.consider(r,{...event,type:'raise',allIn:event.type==='all-in'})}
function start(r){if(r.phase==='play')return;prune(r);if(r.players.length<2||r.players.some(p=>!p.bot&&!p.socket))return;for(let p of r.players){if(!p.stack){p.stack=1000;p.buyins+=1000}Object.assign(p,{cards:[],street:0,total:0,fold:false,acted:false,lastBet:0})}r.hand++;talk.newHand(r);r.phase='play';r.result='';r.payouts=[];r.winningCards=[];r.finalPot=0;r.deck=P.deck();r.board=[];r.dealer=(r.dealer+1)%r.players.length;for(let k=0;k<2;k++)for(let p of r.players)p.cards.push(r.deck.pop());let sb=r.players.length===2?r.dealer:next(r,r.dealer,()=>true),bb=next(r,sb,()=>true);pay(r.players[sb],10);pay(r.players[bb],20);r.bet=20;r.raise=20;say(r,'Welcome to hand '+r.hand+'.');advance(r,bb);if(r.phase==='play')void talk.consider(r,{type:'greet'})}
function player(name,bot=false){return{id:token(),name,bot,stack:1000,buyins:1000,wins:0,cards:[],street:0,total:0,fold:false,acted:false,lastBet:0}}
function makeFamilyRoom(){
 const code=token().slice(0,12);const r={code,players:[],phase:'lobby',board:[],turn:-1,dealer:-1,hand:0,seq:0,message:'Welcome to the Palace.',bet:0,raise:20};rooms.set(code,r);familyRoom=r;return r;
}
function chooseHost(r){if(!r.players.some(p=>p.id===r.host&&p.socket&&!p.departed))r.host=r.players.find(p=>!p.bot&&p.socket&&!p.departed)?.id||null;}
function dropRoom(r){clearTimeout(r.timer);for(const p of r.players)clearTimeout(p.disconnectTimer);talk.resetHistory(r);rooms.delete(r.code);if(familyRoom===r)familyRoom=null;}
function prune(r){
 if(r.phase==='play')return;
 const kept=r.players.filter(p=>!p.departed);if(kept.length!==r.players.length){r.players=kept;r.dealer=-1;talk.resetHistory(r);}
 chooseHost(r);if(!r.players.some(p=>!p.bot)&&!r.players.length){dropRoom(r);}
}
function depart(r,p){
 clearTimeout(p.disconnectTimer);p.socket=null;p.departed=true;chooseHost(r);
 if(!r.players.some(q=>!q.bot&&!q.departed)){dropRoom(r);return;}
 if(r.phase==='play'&&!p.fold&&p.stack>0){
  if(r.players[r.turn]===p){act(r,p,'fold');return;}
  p.fold=true;p.acted=true;say(r,p.name+' has left the table.');
  if(live(r).length===1){finish(r);return;}
 }
 if(r.phase!=='play')prune(r);emit(r);
}
io.on('connection',s=>{let r,p;const err=t=>s.emit('notice',t);
 s.on('join',(data={})=>{
  if(p||!data||typeof data!=='object')return;const {code,key,create}=data;let name=String(data.name||'').trim().slice(0,24);
  // Only one ordinary family table. An invitation or recovery token still selects its existing table.
  if(key){r=rooms.get(String(code));p=r?.players.find(q=>!q.bot&&!q.departed&&q.id===key);
   if(!p){r=null;s.emit('sessionExpired','Your previous table is no longer available. Select your name to join the family table.');return;}
  }else{
   r=code&&!create?rooms.get(String(code)):familyRoom;
   if(code&&!create&&!r){s.emit('sessionExpired','That invitation has expired. Select your name to join the family table.');return;}
   if(!name)return err('Choose your name or enter a guest name.');
   if(!r)r=makeFamilyRoom();
   // Reap seats that deliberately left in the preceding hand before checking capacity.
   if(r.phase!=='play'&&r.players.some(q=>q.departed)){prune(r);if(!rooms.has(r.code))r=makeFamilyRoom();}
   if(r.players.some(q=>!q.departed&&q.name.toLowerCase()===name.toLowerCase()))return err('That name is already seated. Reopen the original tab, or wait for its disconnected seat to be released.');
   if(r.phase==='play'){s.emit('joinWaiting','A hand is in progress at the family table. You will join automatically when it ends.');return;}
   if(r.players.length>=6)return err('The family table is full (six seats). Ask the host to remove a computer player.');
   p=player(name);r.players.push(p);
  }
  clearTimeout(p.disconnectTimer);if(p.socket&&p.socket!==s.id)io.to(p.socket).emit('replaced');p.socket=s.id;p.voicePreference=false;chooseHost(r);s.emit('joined',{code:r.code,key:p.id,name:p.name});emit(r);
 });
 const valid=()=>p&&p.socket===s.id&&!p.departed&&rooms.has(r.code);
const isHost=()=>valid()&&p.id===r.host;
s.on('voicePreference',enabled=>{if(valid()&&typeof enabled==='boolean')p.voicePreference=enabled});
s.on('talkMode',mode=>{if(isHost()&&talk.setMode(r,mode))talkState(r)});
s.on('talkUnlock',code=>{if(!isHost())return;const failure=talk.unlock(r,code);s.emit('talkNotice',failure||'AI voices enabled at this table.');talkState(r)});
s.on('talkForget',()=>{if(isHost()){talk.clearMemory(r);talkState(r);s.emit('talkNotice','The characters’ saved memories have been cleared.')}});
s.on('action',a=>{if(valid())act(r,p,a?.type,a?.target)});s.on('start',()=>{if(valid()&&p.id===r.host)start(r)});s.on('bot',()=>{if(valid()&&p.id===r.host&&r.phase!=='play'){prune(r);if(r.players.length>=6)return;let name=['Tex','Professor Chips','Lady Luck'].find(n=>!r.players.some(q=>q.name===n));if(name){r.players.push(player(name,true));emit(r)}}});s.on('remove',id=>{if(valid()&&p.id===r.host&&r.phase!=='play'&&id!==p.id){let q=r.players.find(q=>q.id===id);if(q){if(q.socket)io.to(q.socket).emit('replaced');depart(r,q)}}});s.on('bailout',()=>{if(valid()&&r.phase!=='play'&&p.stack===0){p.stack=1000;p.buyins+=1000;say(r,dealerLine(r,`The Bank of Vicki has approved ${p.name}'s bailout.`,'bailout'));emit(r)}});s.on('leave',(cb)=>{if(valid()){depart(r,p);p=null;r=null}if(typeof cb==='function')cb({ok:true})});
s.on('disconnect',()=>{if(valid()){p.socket=null;chooseHost(r);emit(r);p.disconnectTimer=setTimeout(()=>{if(!p.socket&&!p.departed&&rooms.has(r.code))depart(r,p)},disconnectGrace);p.disconnectTimer.unref?.()}})});if(require.main===module)server.listen(process.env.PORT||3000,'0.0.0.0');
module.exports={server,io,botDelay};

