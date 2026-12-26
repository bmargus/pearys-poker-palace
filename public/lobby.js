// Lobby-only welcome music. Independent of Peary's existing spoken commentary.
(() => {
  const lobby = document.getElementById('lobby');
  const jazz = document.getElementById('lobbyJazz');
  const toggle = document.getElementById('jazzToggle');
  if (!lobby || !jazz || !toggle) return;
  const normalVolume = 0.38;
  let muted = false, fade = null;
  try { muted = sessionStorage.getItem('palaceJazzMuted') === 'yes'; } catch {}
  const inLobby = () => !lobby.classList.contains('hidden');
  function update() {
    const playing = inLobby() && !jazz.paused && !muted;
    toggle.textContent = playing ? '♪ Pause jazz' : '♪ Play jazz';
    toggle.setAttribute('aria-pressed', String(playing));
    toggle.setAttribute('aria-label', playing ? 'Pause opening jazz' : 'Play opening jazz');
  }
  function cancelFade() {
    if (fade !== null) { clearInterval(fade); fade = null; }
  }
  function play() {
    if (!inLobby() || muted) return;
    cancelFade();
    jazz.volume = normalVolume;
    if (!jazz.paused) { update(); return; }
    try { Promise.resolve(jazz.play()).then(update).catch(update); } catch { update(); }
  }
  function stop() {
    cancelFade();
    if (jazz.paused) { jazz.currentTime = 0; update(); return; }
    const initial = jazz.volume;
    let step = 0;
    fade = setInterval(() => {
      step++;
      jazz.volume = initial * Math.max(0, 1 - step / 12);
      if (step >= 12) {
        cancelFade();
        jazz.pause();
        jazz.currentTime = 0;
        jazz.volume = normalVolume;
        update();
      }
    }, 55);
    update();
  }
  toggle.addEventListener('click', () => {
    if (!inLobby()) return;
    muted = !jazz.paused && !muted;
    try { sessionStorage.setItem('palaceJazzMuted', muted ? 'yes' : 'no'); } catch {}
    if (muted) { cancelFade(); jazz.pause(); update(); } else play();
  });
  for (const name of ['play','pause','ended']) jazz.addEventListener(name, update);
  // Try autoplay, then unlock on the first lobby interaction in restrictive browsers.
  lobby.addEventListener('pointerdown', (event) => {
    if (event.target.closest('#jazzToggle')) return;
    play();
  });
  lobby.addEventListener('keydown', (event) => {
    if (event.target.closest('#jazzToggle')) return;
    play();
  });
  new MutationObserver(() => { if (inLobby()) play(); else stop(); })
    .observe(lobby, { attributes:true, attributeFilter:['class'] });
  jazz.volume = normalVolume;
  update();
  play();
})();
