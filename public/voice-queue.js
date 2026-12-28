'use strict';
// A device-local queue for both the dealer's browser speech and character audio.
// Neither a new action nor a new remark interrupts a line already in progress.
window.createPalaceVoiceQueue=function(){
  let current=null,pending=[];
  function pump(){
    if(current)return;
    // In a rapid burst of human actions, skip stale routine lines rather than
    // letting announcements trail the cards by several hands.
    while(pending.length&&!pending[0].important&&Date.now()-pending[0].added>14000)pending.shift();
    if(!pending.length)return;
    const job=pending.shift();current=job;
    const done=()=>{if(current===job){current=null;pump()}};
    try{job.cleanup=job.start(done)}catch{done()}
  }
  function enqueue(kind,start,important=false){
    if(pending.length>=4){
      const index=pending.findIndex(job=>!job.important&&job.kind==='dealer');
      if(index>=0)pending.splice(index,1);
      else if(!important)return;
      else if(pending.length>=6)pending.shift();
    }
    pending.push({kind,start,important,added:Date.now()});pump();
  }
  function cancel(kind){
    pending=kind?pending.filter(job=>job.kind!==kind):[];
    if(current&&(!kind||current.kind===kind)){
      const job=current;current=null;
      try{job.cleanup?.()}catch{}
    }
    pump();
  }
  return {enqueue,cancel,discard:(kind,keepImportant=false)=>{pending=pending.filter(job=>job.kind!==kind||(keepImportant&&job.important))}};
};
window.createPalaceDealer=function(queue,isVoiceOn){
  function speak(text,important=false){
    if(!isVoiceOn()||!window.speechSynthesis||!text)return;
    queue.enqueue('dealer',done=>{
      if(!isVoiceOn()){done();return}
      const synth=window.speechSynthesis,u=new SpeechSynthesisUtterance(text);
      u.rate=.92;
      const voice=synth.getVoices().find(v=>/Samantha|Serena|Kate|Female/i.test(v.name));
      if(voice)u.voice=voice;
      let ended=false,timer;
      const finish=()=>{if(ended)return;ended=true;clearTimeout(timer);u.onend=null;u.onerror=null;done()};
      u.onend=finish;u.onerror=finish;
      // Speech engines occasionally fail to deliver an end/error event. Only
      // cancel a stuck utterance after a generous timeout, or when explicitly muted.
      const cleanup=()=>{if(ended)return;ended=true;clearTimeout(timer);u.onend=null;u.onerror=null;try{synth.cancel()}catch{}};
      timer=setTimeout(()=>{cleanup();done()},Math.min(45000,Math.max(15000,text.length*160)));
      try{synth.speak(u)}catch{finish()}
      return cleanup;
    },important);
  }
  return {speak};
};
