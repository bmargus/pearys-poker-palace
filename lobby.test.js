const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const script = fs.readFileSync('public/lobby.js', 'utf8');
function fixture({blocked=false, muted=false}={}) {
  let hidden = false, allow = !blocked, observer, intervalId = 0;
  const timers = new Map(), store = new Map(muted ? [['palaceJazzMuted','yes']] : []);
  function element(extra={}) {
    const listeners = {};
    return Object.assign({textContent:'', attributes:{},
      addEventListener(name,fn){(listeners[name]??=[]).push(fn)},
      emit(name,event={}){for(const fn of listeners[name]||[])fn(event)},
      setAttribute(name,value){this.attributes[name]=value}},extra);
  }
  const lobby=element({classList:{contains(name){return name==='hidden' && hidden}}});
  const toggle=element();
  const jazz=element({paused:true,volume:1,currentTime:9,
    play(){if(!allow)return Promise.reject(new Error('Autoplay blocked'));this.paused=false;this.emit('play');return Promise.resolve()},
    pause(){this.paused=true;this.emit('pause')}});
  const elements={lobby,lobbyJazz:jazz,jazzToggle:toggle};
  vm.runInNewContext(script,{
    document:{getElementById(id){return elements[id]}},
    sessionStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
    MutationObserver:class {constructor(fn){observer=fn} observe(){}},
    setInterval(fn){timers.set(++intervalId,fn);return intervalId},
    clearInterval(id){timers.delete(id)}
  });
  return {lobby,toggle,jazz,store,unlock(){allow=true},hide(){hidden=true;observer()},
    tick(){for(const fn of [...timers.values()])fn()},gesture(){lobby.emit('pointerdown',{target:{closest:()=>null}})}};
}
test('unrestricted lobby autoplay, pause preference and play controls',()=>{
  const {jazz,toggle,gesture,store}=fixture();
  assert.equal(jazz.paused,false);assert.equal(jazz.volume,0.38);
  assert.equal(toggle.attributes['aria-pressed'],'true');
  toggle.emit('click');assert.equal(jazz.paused,true);assert.equal(store.get('palaceJazzMuted'),'yes');
  gesture();assert.equal(jazz.paused,true);
  toggle.emit('click');assert.equal(jazz.paused,false);
  assert.equal(store.get('palaceJazzMuted'),'no');
});
test('autoplay restriction falls back to a lobby gesture',async()=>{
  const f=fixture({blocked:true});await Promise.resolve();await Promise.resolve();
  assert.equal(f.jazz.paused,true);assert.equal(f.toggle.attributes['aria-pressed'],'false');
  f.unlock();f.gesture();assert.equal(f.jazz.paused,false);
});
test('music fades out and resets when game opens',()=>{
  const f=fixture();f.hide();assert.equal(f.toggle.attributes['aria-pressed'],'false');
  f.tick();assert.ok(f.jazz.volume<0.38);
  for(let i=0;i<11;i++)f.tick();
  assert.equal(f.jazz.paused,true);assert.equal(f.jazz.currentTime,0);f.gesture();
  assert.equal(f.jazz.paused,true);
});
test('saved mute preference is respected',()=>{
  const f=fixture({muted:true});f.gesture();assert.equal(f.jazz.paused,true);
  f.toggle.emit('click');assert.equal(f.jazz.paused,false);
});
test('welcome screen preserves client controls and all local assets exist',()=>{
  const html=fs.readFileSync('public/index.html','utf8');
  for(const id of ['lobby','game','family','guest','guestName','name','chosen','create','code','join','audio','jazzToggle','lobbyJazz'])
    assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
  for(const name of ['Brad','Jarrett','Quinn'])assert.ok(html.includes('data-name="'+name+'"'));
  for(const file of ['palace.css','lobby.js','media/palace-crest.webp','media/palace-lounge.webp','media/peary-proprietor.webp','media/palace-jazz.mp3'])
    assert.ok(fs.statSync('public/'+file).size>0,file);
});
