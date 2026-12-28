'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createTalk,archive,PERSONAS}=require('./table-talk');
const {equity,decide}=require('./bot-strategy');
const P=require('./poker');
const access='family-test-code-very-long';
const env={OPENAI_API_KEY:'unit-test-key-never-real',POKER_AI_ACCESS_CODE:access};
function room(){
 return {hand:1,phase:'play',board:[],players:[
   {name:'Brad',stack:900,total:100,wins:0,cards:[{r:14,s:0},{r:14,s:1}],socket:'private-socket',id:'private-token'},
   {name:'Tex',stack:900,total:100,wins:0,cards:[{r:3,s:0},{r:4,s:1}],bot:true,id:'bot-token'},
   {name:'Professor Chips',stack:1000,total:0,wins:0,bot:true},
   {name:'Lady Luck',stack:1000,total:0,wins:0,bot:true}
 ],deck:[{r:6,s:3}],code:'private-room-code'};
}
function fakeResponse(s='Well, that pot got interesting.') {
 return {ok:true,json:async()=>({choices:[{message:{audio:{transcript:s,data:'YWJjZA=='}}}]})};
}
test('AI opt-in is required, with no paid calls in a fresh game',async()=>{
 const messages=[];let attempts=0;
 const t=createTalk({env,now:()=>100000,rng:()=>0,fetchImpl:async()=>{attempts++;return fakeResponse()},send:(r,c)=>messages.push(c)});
 const r=room();await t.consider(r,{type:'greet'});
 assert.equal(attempts,0);assert.equal(messages[0].source,'local');
 assert.match(t.unlock(r,'wrong'),/Incorrect/);
 const unconfigured=createTalk({env:{},send:()=>{}});
 assert.match(unconfigured.unlock(room(),access),/not configured/);
});
test('AI audio payload sends only public context, alternate voices and source captions',async()=>{
 let request,now=100000;
 const messages=[];
 const t=createTalk({env,now:()=>now,rng:()=>0,fetchImpl:async(u,opts)=>{request=JSON.parse(opts.body);assert.match(u,/api.openai.com/);return fakeResponse()},send:(r,c)=>messages.push(c)});
 const r=room();
 assert.equal(t.unlock(r,access),null);
 t.action(r,r.players[0],'raise',100);
 await t.consider(r,{type:'raise',player:'Brad',amount:100});
 assert.equal(request.model,'gpt-audio-1.5');
 assert.equal(request.audio.voice,PERSONAS.Tex.voice);
 assert.equal(request.store,false);
 const context=JSON.parse(request.messages[1].content);
 assert.equal(context.recentActions[0].player,'Brad');
 assert.equal(context.players[0].name,'Brad');
 assert.doesNotMatch(JSON.stringify(request),/private-socket|private-token|private-room-code|bot-token|"cards"|"deck"/);
 assert.equal(messages[0].source,'ai');assert.equal(messages[0].audio,'YWJjZA==');
 assert.equal(t.snapshot(r).history[0].audio,undefined);
 now+=15000;r.hand++;t.newHand(r);
 await t.consider(r,{type:'greet'});
 assert.equal(request.audio.voice,PERSONAS['Professor Chips'].voice);
 now+=15000;r.hand++;t.newHand(r);
 // Remove Tex to ensure the third distinct configured voice is reachable.
 r.players.splice(1,1);
 await t.consider(r,{type:'greet'});
 assert.equal(request.audio.voice,PERSONAS['Lady Luck'].voice);
});
test('failure produces labelled local fallback and enforces a cooldown',async()=>{
 let calls=0, now=100000;
 const messages=[];
 const t=createTalk({env,now:()=>now,rng:()=>0,fetchImpl:async()=>{calls++;return {ok:false,status:429}},onError:()=>{},send:(r,c)=>messages.push(c)});
 const r=room();t.unlock(r,access);
 await t.consider(r,{type:'greet'});
 assert.equal(messages[0].source,'local');assert.equal(calls,1);assert.equal(t.snapshot(r).limited,true);
 now+=16000;r.hand++;t.newHand(r);await t.consider(r,{type:'greet'});assert.equal(calls,1);
});
test('daily request limit and disabling voice banter',async()=>{
 let now=100000,calls=0;
 const t=createTalk({env:{...env,POKER_AI_DAILY_LIMIT:'1'},now:()=>now,rng:()=>0,fetchImpl:async()=>{calls++;return fakeResponse()},send:()=>{}});
 const r=room();t.unlock(r,access);
 await t.consider(r,{type:'greet'});now+=16000;r.hand++;t.newHand(r);await t.consider(r,{type:'greet'});
 assert.equal(calls,1);assert.equal(t.snapshot(r).limited,true);
 t.setMode(r,'off');now+=16000;t.newHand(r);assert.equal(await t.consider(r,{type:'greet'}),false);
});
test('late AI response is not delivered into a different hand',async()=>{
 let unblock;
 const t=createTalk({env,now:()=>100000,rng:()=>0,fetchImpl:()=>new Promise(r=>{unblock=r}),send:()=>assert.fail('stale comment')});
 const r=room();t.unlock(r,access);
 const pending=t.consider(r,{type:'greet'});r.hand++;t.newHand(r);unblock(fakeResponse());
 assert.equal(await pending,false);
});
test('session memory and optional durable family memory; guest hands excluded',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'poker-memory-'));
 try {
  const filename=path.join(dir,'memory.json');
  const t=createTalk({env:{...env,POKER_MEMORY_FILE:filename},now:()=>100000,send:()=>{}});
  const r=room();t.unlock(r,access);
  r.phase='showdown';r.finalPot=200;r.payouts=[{name:'Brad',amount:200}];r.winningCards=[];
  t.action(r,r.players[0],'raise',100);
  t.remember(r);assert.equal(t.snapshot(r).memories,1);
  assert.equal(t.snapshot(r).persistent,true);
  assert.match(archive({filename}).list()[0].summary,/Brad.*200-chip pot/);
  const newRoom=room();t.unlock(newRoom,access);assert.equal(t.snapshot(newRoom).sharedMemories,1);
  r.players.push({name:'Guest Person',stack:1000,socket:'x'});
  t.remember(r);assert.equal(archive({filename}).list().length,1);
  t.clearMemory(r);assert.equal(archive({filename}).list().length,0);
 } finally {fs.rmSync(dir,{recursive:true,force:true})}
});
test('bot equity respects known board, and returned decisions are legal',()=>{
 const cards=[{r:14,s:0},{r:13,s:0}];
 const board=[{r:12,s:0},{r:11,s:0},{r:10,s:0},{r:2,s:1},{r:3,s:2}];
 assert.equal(P.label(cards.concat(board)),'Royal flush');
 assert.equal(equity(cards,board,4),1);
 for(const name of Object.keys(PERSONAS)){
   const info={name,cards,board,opponents:2,need:20,pot:150,stack:300,street:0,bet:20,raise:20,canRaise:true};
   const d=decide(info);
   if(d.action==='raise')assert.ok(d.target>=40&&d.target<=300);
   assert.notEqual(decide({...info,canRaise:false}).action,'raise');
   assert.notEqual(decide({...info,stack:15}).action,'raise');
 }
});
