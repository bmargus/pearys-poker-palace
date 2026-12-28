'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {io:connect}=require('socket.io-client');
delete process.env.OPENAI_API_KEY;
delete process.env.POKER_AI_ACCESS_CODE;
delete process.env.POKER_MEMORY_FILE;
const {server,io,botDelay}=require('./server');
const wait=(s,event,predicate=()=>true,timeout=20000)=>new Promise((resolve,reject)=>{
 const timer=setTimeout(()=>{s.off(event,handler);reject(Error(event+' timed out'))},timeout);
 function handler(v){if(predicate(v)){clearTimeout(timer);s.off(event,handler);resolve(v)}}
 s.on(event,handler);
});
test('three humans and three bots can play through a hand, share comments and preserve hidden cards', {timeout:40000},async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port;
 const a=connect(url,{forceNew:true}), b=connect(url,{forceNew:true}), c=connect(url,{forceNew:true});
 let last,bLast,cLast,comments=[],otherComments=[],thirdComments=[];b.on('state',s=>{bLast=s});c.on('state',s=>{cLast=s});c.on('tableTalk',x=>thirdComments.push(x));
 a.on('state',s=>{last=s});a.on('tableTalk',c=>comments.push(c));b.on('tableTalk',c=>otherComments.push(c));
 try{
  await Promise.all([wait(a,'connect'),wait(b,'connect'),wait(c,'connect')]);
  let joined=wait(a,'joined');let initial=wait(a,'state');a.emit('join',{create:true,name:'Brad'});let table=await joined;await initial;
  let next=wait(a,'state',s=>s.players.length===2);b.emit('join',{code:table.code,name:'Quinn'});await next;
  next=wait(a,'state',s=>s.players.length===3);c.emit('join',{code:table.code,name:'Jarrett'});await next;
  for(let n=4;n<=6;n++){next=wait(a,'state',s=>s.players.length===n);a.emit('bot');await next}
  assert.deepEqual(last.players.filter(p=>p.bot).map(p=>p.name),['Tex','Professor Chips','Lady Luck']);
  const settings=wait(a,'talkState',s=>s.mode==='lively');a.emit('talkMode','lively');await settings;
  // Non-host cannot change room-wide settings.
  b.emit('talkMode','off');
  const start=wait(a,'state',s=>s.hand===1&&s.phase==='play');
  a.emit('start');let s=await start;
  assert.ok(s.players.find(p=>p.name==='Brad').cards.length===2);
  assert.ok(s.players.filter(p=>p.name!=='Brad').every(p=>p.cards.length===0));
  const winner=wait(a,'state',s=>s.phase==='showdown',30000);
  // Human turns: check/call promptly; bots decide on their own.
  const acting=new Set();
  const drive=(socket,s)=>{if(s.phase==='play'&&s.turn===s.me){const key=s.me+':'+s.seq;if(acting.has(key))return;acting.add(key);socket.emit('action',{type:'call'})}};
  a.on('state',s=>drive(a,s));b.on('state',s=>drive(b,s));c.on('state',s=>drive(c,s));
  drive(a,last);
  if(bLast)drive(b,bLast);if(cLast)drive(c,cLast);
  const result=await winner;
  assert.equal(result.players.reduce((sum,p)=>sum+p.stack,0),6000);
  assert.equal(result.talk.memories,1);
  if(!comments.length)await wait(a,'tableTalk');
  if(!otherComments.length)await wait(b,'tableTalk');
  if(!thirdComments.length)await wait(c,'tableTalk');
  assert.ok(comments.length>0,'at least one local character comment');
  assert.equal(comments[0].text,otherComments[0].text);assert.equal(comments[0].text,thirdComments[0].text);
 }finally{a.disconnect();b.disconnect();c.disconnect();await new Promise(r=>io.close(r))}
});


test('bots pause for spoken announcements only while a connected player has voice enabled',()=>{
 const p={name:'Brad',socket:'connected',voicePreference:false};
 const r={players:[p,{name:'Tex',bot:true}],message:'Professor Chips calls.'};
 assert.equal(botDelay(r),900);
 p.voicePreference=true;
 assert.ok(botDelay(r)>=1650);
 const short=botDelay(r);
 r.message='Tex goes all in! How very daring. Let us see what happens.';
 assert.ok(botDelay(r)>short);
 assert.ok(botDelay(r)<=5200);
 p.socket=null;
 assert.equal(botDelay(r),900);
});

test("Peary's optional quips are context-specific, restrained and never repeated in one table",()=>{
 const {dealerLine,remarks}=require('./dealer-talk');
 const room={hand:1};
 const allLines=Object.values(remarks).flatMap(bank=>bank.lines);
 assert.equal(new Set(allLines).size,allLines.length);
 assert.equal(dealerLine(room,'Tex folds.','fold',()=>.95),'Tex folds.');
 assert.equal(dealerLine(room,'Tex raises to 100!',null,()=>0),'Tex raises to 100!');
 const heard=new Set();
 for(const [event,bank] of Object.entries(remarks)){
  for(let i=0;i<bank.lines.length;i++){
   room.hand++;
   const full=dealerLine(room,'Announcement.',event,()=>0);
   const remark=full.slice('Announcement. '.length);
   assert.ok(bank.lines.includes(remark),event);
   assert.ok(!heard.has(remark));heard.add(remark);
   // A second eligible event in the same hand gets the factual line only.
   assert.equal(dealerLine(room,'Another action.',event,()=>0),'Another action.');
  }
  room.hand++;
  assert.equal(dealerLine(room,'Announcement.',event,()=>0),'Announcement.');
 }
 assert.equal(heard.size,allLines.length);
 assert.equal(dealerLine({hand:1},'Tex folds.','fold',()=>0),'Tex folds. '+remarks.fold.lines[0]);
});
