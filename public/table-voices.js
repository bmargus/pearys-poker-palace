'use strict';
window.createCharacterTalk=function(socket,isVoiceOn,voiceQueue){
  const $=id=>document.getElementById(id);
  const profiles={
    Tex:{initials:'TX',css:'tex'},
    'Professor Chips':{initials:'PC',css:'professor'},
    'Lady Luck':{initials:'LL',css:'lady'}
  };
  const banks={tex:'/media/voices/tex.mp3?v=1',professor:'/media/voices/professor.mp3?v=1',lady:'/media/voices/lady.mp3?v=1'};
  const audio=new Audio();
  const buffers=new Map();
  let context, sourceNode, state,host=false,bots=false,history=[],lastId=0,active=false,generation=0,resetTimer=null,completion=null;
  audio.preload='auto';
  const clearTimer=()=>{if(resetTimer!==null){clearTimeout(resetTimer);resetTimer=null}};
  function finish(g){if(g===generation){active=false;clearTimer();const done=completion;completion=null;done?.()}}
  function stopPlayback(){
    generation++;active=false;completion=null;clearTimer();
    if(sourceNode){try{sourceNode.stop()}catch{}sourceNode=null}
    audio.onended=null;audio.onerror=null;audio.pause();audio.removeAttribute('src');audio.load();
  }
  function stop(){voiceQueue.cancel('character')}
  function loadBank(bank){
    if(!context||!Object.hasOwn(banks,bank))return Promise.reject(Error('No recording'));
    if(!buffers.has(bank)){
      const pending=fetch(banks[bank]).then(r=>{
        if(!r.ok)throw Error('Recording unavailable');
        return r.arrayBuffer();
      }).then(bytes=>context.decodeAudioData(bytes));
      buffers.set(bank,pending);
      pending.catch(()=>{if(buffers.get(bank)===pending)buffers.delete(bank)});
    }
    return buffers.get(bank);
  }
  function unlock(){
    try{
      const AudioContext=window.AudioContext||window.webkitAudioContext;
      if(!AudioContext)return;
      context||=new AudioContext();
      // Invoked directly by the player's Voice button, which unlocks
      // browsers that require a deliberate gesture before audio.
      context.resume().catch(()=>{});
      for(const bank of Object.keys(banks))loadBank(bank).catch(()=>{});
    }catch{}
  }
  function captionOnly(g){
    if(g!==generation)return;
    finish(g);
    $('talkNotice').textContent='Voice audio was unavailable on this device. The captions are still shown.';
  }
  async function recorded(comment,g){
    const clip=comment.clip;
    if(!clip||!Object.hasOwn(banks,clip.bank)||!Number.isInteger(clip.index)||clip.index<0||clip.index>=24||!context){captionOnly(g);return}
    try{
      const buffer=await loadBank(clip.bank);
      if(g!==generation||!isVoiceOn())return;
      if(context.state!=='running')await context.resume();
      if(g!==generation||!isVoiceOn())return;
      sourceNode=context.createBufferSource();
      sourceNode.buffer=buffer;sourceNode.connect(context.destination);
      sourceNode.onended=()=>{if(g===generation){sourceNode=null;finish(g)}};
      // One independent prerecorded remark per 5.5-second slot.
      sourceNode.start(0,clip.index*5.5,4.9);
    }catch{captionOnly(g)}
  }
  function play(comment,done){
    if(!isVoiceOn()){done();return}
    stopPlayback();const g=generation;active=true;completion=done;
    resetTimer=setTimeout(()=>{if(g===generation){stopPlayback();done()}},18000);
    if(comment.audio&&comment.source==='ai'){
      audio.src='data:audio/mpeg;base64,'+comment.audio;
      audio.onended=()=>finish(g);
      audio.onerror=()=>captionOnly(g);
      try{Promise.resolve(audio.play()).catch(()=>captionOnly(g))}catch{captionOnly(g)}
    }else if(comment.clip)void recorded(comment,g);
    else captionOnly(g);
    // Intentionally no browser speech-synthesis fallback for the opponents:
    // a caption is preferable to a robotic or inaccurate spoken substitute.
    return stopPlayback;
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
    $('talkSource').textContent=latest?(latest.source==='ai'?'AI-generated':'Recorded voice'):'';
    $('talkCaption').textContent=state.mode==='off'?'The characters are taking a quiet break.':latest?.text||'The computer players will have something to say when the cards are dealt.';
    const mode=state.enabled?(state.limited?'AI enabled · temporarily using recorded dialogue':'AI voices enabled'):(state.available?'Recorded character voices · AI can be unlocked by host':'Recorded character voices · no API needed');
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
    if(data.mode==='off')stop();
    render();
  }
  socket.on('talkState',data=>{if(!data.history?.length){history=[];stop()}update(data,host,bots,true)});
  socket.on('talkNotice',message=>{$('talkNotice').textContent=message});
  socket.on('tableTalk',comment=>{
    if(!state||state.mode==='off'||comment.id<=lastId)return;
    lastId=comment.id;
    const {audio:unused,...caption}=comment;
    history.push(caption);history=history.slice(-8);
    render();
    if(isVoiceOn())voiceQueue.enqueue('character',done=>play(comment,done));
  });
  socket.on('disconnect',stop);
  $('talkMode').onchange=()=>socket.emit('talkMode',$('talkMode').value);
  $('talkUnlock').onsubmit=e=>{e.preventDefault();const code=$('talkCode').value;$('talkCode').value='';socket.emit('talkUnlock',code)};
  $('talkForget').onclick=()=>{if(confirm('Clear this table’s memories and, if AI is enabled, earlier shared family memories?'))socket.emit('talkForget')};
  return {update,stop,unlock,busy:()=>active};
};
