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
 const t=createTalk({env,now:()=>now,rng:()=>0,fetchImpl:async(u,opts)=>{request=JSON.parse(opts.body);assert.match(u,/api.openai.com/);return fakeResponse('A new comment from '+request.audio.voice+'.')},send:(r,c)=>messages.push(c)});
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
 now+=21000;r.hand++;t.newHand(r);
 await t.consider(r,{type:'greet'});
 assert.equal(request.audio.voice,PERSONAS['Professor Chips'].voice);
 now+=21000;r.hand++;t.newHand(r);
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
 now+=21000;r.hand++;t.newHand(r);await t.consider(r,{type:'greet'});assert.equal(calls,1);
});
test('daily request limit and disabling voice banter',async()=>{
 let now=100000,calls=0;
 const t=createTalk({env:{...env,POKER_AI_DAILY_LIMIT:'1'},now:()=>now,rng:()=>0,fetchImpl:async()=>{calls++;return fakeResponse()},send:()=>{}});
 const r=room();t.unlock(r,access);
 await t.consider(r,{type:'greet'});now+=21000;r.hand++;t.newHand(r);await t.consider(r,{type:'greet'});
 assert.equal(calls,1);assert.equal(t.snapshot(r).limited,true);
 t.setMode(r,'off');now+=21000;t.newHand(r);assert.equal(await t.consider(r,{type:'greet'}),false);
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

test('the 72 recorded remarks have unique indices and text',()=>{
 const bank=require('./character-lines.json'),texts=new Set();
 assert.deepEqual(Object.keys(bank),Object.keys(PERSONAS));
 for(const [name,categories] of Object.entries(bank)){
   const clips=Object.values(categories).flat();
   assert.equal(clips.length,24);
   assert.deepEqual(clips.map(c=>c.index).sort((a,b)=>a-b),Array.from({length:24},(_,i)=>i));
   assert.equal(new Set(clips.map(c=>c.bank)).size,1);
   for(const clip of clips){
     assert.ok(fs.statSync(path.join(__dirname,'public/media/voices',clip.bank+'.mp3')).size>10000);
     assert.ok(!texts.has(clip.text));texts.add(clip.text);
   }
 }
 assert.equal(texts.size,72);
});
test('local remarks match events, alternate speakers, and never repeat even after history is cleared',async()=>{
 let now=100000;
 const messages=[],bank=require('./character-lines.json');
 const t=createTalk({env:{},now:()=>now,rng:()=>0,send:(r,c)=>messages.push(c)});
 const r=room();
 async function event(e,phase='play'){
   now+=21000;r.hand++;r.phase=phase;t.newHand(r);
   return t.consider(r,e);
 }
 // Exhaust all twelve ordinary raise recordings; the 13th event stays quiet.
 for(let i=0;i<12;i++) {
   assert.equal(await event({type:'raise',player:'Brad',amount:100}),true);
   const c=messages.at(-1);
   assert.ok(bank[c.speaker].raise.some(x=>x.text===c.text&&x.index===c.clip.index&&x.bank===c.clip.bank));
   if(i>0)assert.notEqual(c.speaker,messages.at(-2).speaker);
   if(i===7)t.clearMemory(r);
 }
 assert.equal(await event({type:'raise',player:'Brad',amount:100}),false);
 assert.equal(new Set(messages.map(c=>c.text)).size,12);
 assert.equal(await event({type:'raise',player:'Brad',allIn:true}),true);
 assert.ok(bank[messages.at(-1).speaker].allin.some(c=>c.text===messages.at(-1).text));
 const winner=messages.at(-1).speaker==='Tex'?'Professor Chips':'Tex';
 r.players=r.players.filter(p=>!p.bot||p.name===winner);
 assert.equal(await event({type:'result',winners:[winner],payouts:[{name:winner,net:100}]},'showdown'),true);
 assert.ok(bank[winner].win.some(c=>c.text===messages.at(-1).text));
 assert.equal(await event({type:'result',winners:['Brad'],payouts:[{name:'Brad',net:100}]},'showdown'),true);
 assert.ok(bank[winner].lose.some(c=>c.text===messages.at(-1).text));
 assert.equal(await event({type:'result',winners:['Brad',winner],payouts:[{name:'Brad',net:30},{name:winner,net:30}]},'showdown'),true);
 assert.ok(bank[winner].split.some(c=>c.text===messages.at(-1).text));
 // Actual completed hands are remembered, and a repeated winner triggers a streak remark.
 r.payouts=[{name:'Brad',amount:200,net:100}];r.finalPot=200;r.winningCards=[];
 t.remember(r);now+=21000;r.hand++;t.newHand(r);
 assert.equal(await t.consider(r,t.remember(r)),true);
 assert.ok(bank[winner].streak.some(c=>c.text===messages.at(-1).text));
 assert.equal(new Set(messages.map(c=>c.text)).size,messages.length);
});

test('browser plays the matched recording slice, unlocks by gesture, and can mute it',async()=>{
 const vm=require('node:vm'),handlers={},nodes=new Map(),fetches=[],starts=[];
 let stops=0,resumes=0,spoken=0;
 function node(){
   return {textContent:'',className:'',classList:{toggle(){}},replaceChildren(){},append(){}};
 }
 class Audio {
   pause(){} load(){} removeAttribute(){} play(){return Promise.resolve()}
 }
 class AudioContext {
   state='suspended';
   destination={};
   resume(){resumes++;this.state='running';return Promise.resolve()}
   decodeAudioData(){return Promise.resolve({duration:132})}
   createBufferSource(){return {connect(){},start(...args){starts.push(args)},stop(){stops++}}}
 }
 const speechSynthesis={cancel(){},speak(){spoken++}};
 const sandbox={window:{AudioContext,speechSynthesis},speechSynthesis,Audio,
   document:{getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)},
     createElement:node,createTextNode:s=>s},
   fetch:async url=>{fetches.push(url);return {ok:true,arrayBuffer:async()=>new ArrayBuffer(1)}},
   setTimeout,clearTimeout};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'public/voice-queue.js'),'utf8'),sandbox);
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'public/table-voices.js'),'utf8'),sandbox);
 let voice=true;
 const talk=sandbox.window.createCharacterTalk({on:(event,fn)=>{handlers[event]=fn}},()=>voice,sandbox.window.createPalaceVoiceQueue());
 talk.update({mode:'light',history:[]},true,true);
 talk.unlock();
 handlers.tableTalk({id:1,speaker:'Tex',text:'Test recording',clip:{bank:'tex',index:23},source:'local'});
 await new Promise(r=>setImmediate(r));
 assert.equal(resumes,1);
 assert.equal(fetches.length,3);assert.ok(fetches.every(x=>x.startsWith('/media/voices/')));
 assert.deepEqual(starts,[[0,126.5,4.9]]);
 assert.equal(nodes.get('talkCaption').textContent,'Test recording');
 assert.equal(nodes.get('talkSource').textContent,'Recorded voice');
 voice=false;talk.stop();
 assert.equal(stops,1);assert.equal(spoken,0);assert.equal(talk.busy(),false);
 handlers.tableTalk({id:2,speaker:'Lady Luck',text:'Muted remark',clip:{bank:'lady',index:0},source:'local'});
 assert.equal(starts.length,1);assert.equal(nodes.get('talkCaption').textContent,'Muted remark');
});


test('announcer and character audio take turns, including rapid consecutive bot actions',()=>{
 const vm=require('node:vm');
 const heard=[],utterances=[],interruptions=[],timers=new Map();let timerId=0;
 const speechSynthesis={
  getVoices:()=>[],
  speak(u){heard.push(u.text);utterances.push(u)},
  cancel(){interruptions.push('dealer cancelled')}
 };
 const sandbox={window:{speechSynthesis},SpeechSynthesisUtterance:class{constructor(text){this.text=text}},setTimeout(fn){timers.set(++timerId,fn);return timerId},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'public/voice-queue.js'),'utf8'),sandbox);
 const q=sandbox.window.createPalaceVoiceQueue();
 const dealer=sandbox.window.createPalaceDealer(q,()=>true);
 let finishedCharacter;
 dealer.speak('Peary welcomes you to hand one.');
 q.enqueue('character',done=>{heard.push('Tex speaking');finishedCharacter=done;return()=>interruptions.push('Tex cancelled')});
 dealer.speak('Tex calls.');
 dealer.speak('Professor Chips raises.');
 assert.deepEqual(heard,['Peary welcomes you to hand one.']);
 assert.deepEqual(interruptions,[]);
 utterances[0].onend();
 assert.deepEqual(heard,['Peary welcomes you to hand one.','Tex speaking']);
 finishedCharacter();
 assert.equal(heard.at(-1),'Tex calls.');
 utterances[1].onend();
 assert.equal(heard.at(-1),'Professor Chips raises.');
 assert.deepEqual(interruptions,[]);
 utterances[2].onend();
 assert.equal(timers.size,0);
 // Quiet mode silences characters only; muting cancels remaining audio.
 dealer.speak('Lady Luck checks.');
 q.enqueue('character',()=>assert.fail('quiet mode should discard pending character speech'));
 q.cancel('character');
 assert.deepEqual(interruptions,[]);
 q.cancel();
 assert.deepEqual(interruptions,['dealer cancelled']);
});
test('fast human turns discard stale pending narration instead of interrupting active speech',()=>{
 const vm=require('node:vm'),sandbox={window:{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'public/voice-queue.js'),'utf8'),sandbox);
 const q=sandbox.window.createPalaceVoiceQueue(),heard=[];let finish;
 q.enqueue('dealer',done=>{heard.push('current');finish=done;return()=>assert.fail('should not interrupt')});
 for(let i=0;i<12;i++)q.enqueue('dealer',done=>{heard.push(i);done()});
 q.enqueue('dealer',done=>{heard.push('result');done()},true);
 assert.deepEqual(heard,['current']);
 finish();
 assert.equal(heard.at(-1),'result');
 assert.ok(heard.length<=5);
 assert.ok(heard.includes(11));
});
