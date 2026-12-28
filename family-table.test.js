'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {io:connect}=require('socket.io-client');
process.env.POKER_DISCONNECT_MS='800';
delete process.env.OPENAI_API_KEY;delete process.env.POKER_AI_ACCESS_CODE;
const {server,io}=require('./server');
const wait=(s,event,fn=()=>true,ms=5000)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>{s.off(event,cb);reject(Error(event+' timed out'))},ms);function cb(v){if(fn(v)){clearTimeout(timer);s.off(event,cb);resolve(v)}}s.on(event,cb)});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
test('family players independently join one table, late arrivals wait, departing seats are released and recovery works',async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port,clients=[];
 async function client(){let s=connect(url,{forceNew:true,reconnection:false});clients.push(s);await wait(s,'connect');return s;}
 async function join(s,data){const j=wait(s,'joined'),st=wait(s,'state');s.emit('join',data);return [await j,await st]}
 try{
  const a=await client(),b=await client(),c=await client();
  // Both browsers independently select their own names, with no invitation.
  const bothA=wait(a,'state',s=>s.players.length===2),bothB=wait(b,'state',s=>s.players.length===2);
  const [aa,bb]=await Promise.all([join(a,{create:true,name:'Brad'}),join(b,{create:true,name:'Quinn'})]);
  assert.equal(aa[0].code,bb[0].code);
  for(const s of await Promise.all([bothA,bothB]))assert.deepEqual(s.players.map(p=>p.name).sort(),['Brad','Quinn']);
  const host=aa[1].host?a:b,other=host===a?b:a;
  const playing=wait(host,'state',s=>s.phase==='play');host.emit('start');const hand=await playing;
  const waiting=wait(c,'joinWaiting');c.emit('join',{name:'Jarrett',create:true});assert.match(await waiting,/hand is in progress/);
  const winner=wait(host,'state',s=>s.phase==='showdown');
  (hand.turn===hand.me?host:other).emit('action',{type:'fold'});await winner;
  const [cc,joined]=await join(c,{name:'Jarrett',create:true});assert.equal(cc.code,aa[0].code);assert.equal(joined.players.length,3);
  const duplicate=await client(),denied=wait(duplicate,'notice');duplicate.emit('join',{name:'Jarrett',create:true});assert.match(await denied,/already seated/);
  // Authentic recovery while the old browser's connection is still alive.
  const replacement=await client(),replaced=wait(c,'replaced');
  const [restored]=await join(replacement,{key:cc.key,code:cc.code});await replaced;assert.equal(restored.key,cc.key);
  const hostTransferred=wait(other,'state',s=>s.host&&s.players.length===2);host.emit('leave');const after=await hostTransferred;assert.equal(after.players.some(p=>p.id===cc.key),true);
  // An abandoned seat is eventually removed, rather than blocking the next game.
  replacement.disconnect();await wait(other,'state',s=>s.players.length===1);
  other.emit('leave');await delay(100);
  const fresh=await client(),[newSeat]=await join(fresh,{create:true,name:'Quinn'});assert.notEqual(newSeat.code,cc.code);
  const old=await client(),expired=wait(old,'sessionExpired');old.emit('join',{code:cc.code,key:cc.key});assert.match(await expired,/no longer available/);
 }finally{clients.forEach(s=>s.disconnect());await new Promise(r=>io.close(r))}
});
