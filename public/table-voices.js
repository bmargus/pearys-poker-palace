'use strict';
window.createCharacterTalk=function(socket,isVoiceOn){
  const $=id=>document.getElementById(id);
  const profiles={
    Tex:{initials:'TX',css:'tex',rate:.88,pitch:.82,match:/Alex|Rocko|Aaron|Fred|Daniel/i},
    'Professor Chips':{initials:'PC',css:'professor',rate:.98,pitch:1.06,match:/Daniel|Oliver|Arthur|Gordon|Reed/i},
    'Lady Luck':{initials:'LL',css:'lady',rate:1.04,pitch:1.12,match:/Samantha|Ava|Serena|Kate|Zoe/i}
  };
  const audio=new Audio();
  let state,host=false,bots=false,history=[],lastId=0,active=false,generation=0,resetTimer=null;
  audio.preload='auto';
  const clearTimer=()=>{if(resetTimer!==null){clearTimeout(resetTimer);resetTimer=null}};
  function finish(g){if(g===generation){active=false;clearTimer()}}
  function stop(){
    generation++;active=false;clearTimer();
    audio.pause();audio.removeAttribute('src');audio.load();
    if(window.speechSynthesis)speechSynthesis.cancel();
  }
  function browserSpeak(comment,g){
    if(g!==generation||!isVoiceOn()||!window.speechSynthesis||!window.SpeechSynthesisUtterance){finish(g);return}
    const profile=profiles[comment.speaker]||profiles.Tex;
    try{
      speechSynthesis.cancel();
      const u=new SpeechSynthesisUtterance(comment.text);
      const voices=speechSynthesis.getVoices().filter(v=>v.lang.startsWith('en'));
      const preferred=voices.find(v=>profile.match.test(v.name));
      if(preferred)u.voice=preferred;
      u.lang=preferred?.lang||'en-US';u.rate=profile.rate;u.pitch=profile.pitch;
      u.onend=u.onerror=()=>finish(g);
      speechSynthesis.speak(u);
    }catch{finish(g)}
  }
  function play(comment){
    if(!isVoiceOn())return;
    stop();const g=generation;active=true;
    resetTimer=setTimeout(()=>{if(g===generation)stop()},18000);
    if(comment.audio&&comment.source==='ai'){
      audio.src='data:audio/mpeg;base64,'+comment.audio;
      audio.onended=()=>finish(g);
      audio.onerror=()=>{if(g===generation&&active){audio.pause();browserSpeak(comment,g)}};
      try{
        Promise.resolve(audio.play()).catch(()=>{if(g===generation&&active){audio.pause();browserSpeak(comment,g)}});
      } catch{browserSpeak(comment,g)}
    }else browserSpeak(comment,g);
  }
  function render(){
    if(!state)return;
    $('tableTalk').classList.toggle('hidden',!bots&&!host);
    $('talkHost').classList.toggle('hidden',!host);
    $('talkMode').value=state.mode;
    $('talkUnlock').classList.toggle('hidden',!host||!state.available||state.enabled);
    const latest=history.at(-1),profile=latest&&profiles[latest.speaker];
    $('talkSpeaker').textContent=latest?.speaker||'Table talk';
    $('talkAvatar').textContent=profile?.initials||'♣';
    $('talkAvatar').className='talk-avatar '+(profile?.css||'');
    $('talkSource').textContent=latest?(latest.source==='ai'?'AI-generated':'Local comment'):'';
    $('talkCaption').textContent=state.mode==='off'?'The characters are taking a quiet break.':latest?.text||'The computer players will have something to say when the cards are dealt.';
    const mode=state.enabled?(state.limited?'AI enabled · temporarily using local comments':'AI voices enabled'):(state.available?'Local characters · AI can be unlocked by host':'Local characters · AI not configured');
    const memory=state.enabled?(' · '+(state.persistent?'Family memory saved across restarts':'Family memory lasts until server restart')):'';
    $('talkStatus').textContent=mode+memory+'. '+(state.memories||0)+' completed hands remembered at this table.'+(state.sharedMemories?' '+state.sharedMemories+' recent family hands available.':'');
    const log=$('talkHistory');log.replaceChildren();
    for(const comment of history.slice(-6).reverse()){
      const p=document.createElement('p'),name=document.createElement('strong');
      name.textContent=comment.speaker+': ';p.append(name,document.createTextNode(comment.text));log.append(p);
    }
  }
  function update(data,isHost,hasBots,forced=false){
    if(!data)return;
    state=data;host=isHost;bots=hasBots;
    // On reconnect, display history without unexpectedly replaying old audio.
    if(forced || (data.history?.length&&data.history.at(-1).id>=lastId)){
      history=data.history||[];lastId=history.at(-1)?.id||lastId;
    }
    if(data.mode==='off'&&active)stop();
    render();
  }
  socket.on('talkState',data=>{if(!data.history?.length){history=[];stop()}update(data,host,bots,true)});
  socket.on('talkNotice',message=>{$('talkNotice').textContent=message});
  socket.on('tableTalk',comment=>{
    if(!state||state.mode==='off'||comment.id<=lastId)return;
    lastId=comment.id;
    const {audio:unused,...caption}=comment;
    history.push(caption);history=history.slice(-8);
    render();play(comment);
  });
  socket.on('disconnect',stop);
  $('talkMode').onchange=()=>socket.emit('talkMode',$('talkMode').value);
  $('talkUnlock').onsubmit=e=>{e.preventDefault();const code=$('talkCode').value;$('talkCode').value='';socket.emit('talkUnlock',code)};
  $('talkForget').onclick=()=>{if(confirm('Clear this table’s memories and, if AI is enabled, earlier shared family memories?'))socket.emit('talkForget')};
  return {update,stop,busy:()=>active};
};
