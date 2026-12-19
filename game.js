(() => {
  'use strict';

  const canvas = document.querySelector('#game');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);
  const ui = {
    score: $('score'), goal: $('goalDistance'), hearts: $('hearts'), combo: $('combo'), progress: $('progressFill'), pause: $('pauseBtn'), start: $('startScreen'),
    pauseScreen: $('pauseScreen'), over: $('gameOverScreen'), finish: $('finishScreen'), select: $('stageSelectScreen'), toast: $('toast'),
    wallpaper: $('wallpaperBtn'), homeWallpaper: $('homeWallpaperLink'), wallpaperScreen: $('wallpaperScreen'),
    loading: $('loadingScreen'), loadingText: $('loadingText'), loadingRetry: $('loadingRetryBtn'),
    finalScore: $('finalScore'), finalDistance: $('finalDistance'), best: $('bestText'),
    shell: document.querySelector('.game-shell'), teachTip: $('teachTip'), teachZone: $('teachZone'), jumpBtn: $('jumpBtn'),
    stageLabel: $('stageLabel'), stageBanner: $('stageBanner'), winScore: $('winScore'), stageGrid: $('stageGrid'),
    completeCode: $('completeCode'), completeTitle: $('completeTitle'), completeMessage: $('completeMessage'), stars: $('starResult'), collect: $('collectText'), next: $('nextStageBtn')
  };

  let W = 390, H = 760, dpr = 1;
  let state = 'menu';
  let score = 0, speed = 240, spawnTimer = 0, last = 0, time = 0;
  let backgroundOffset = 0, hearts = 3, shake = 0, safeLane = 1, jumpBuffer = 0;
  let combo = 0, bestCombo = 0, readyTimer = 0;
  // 連擊：連續撿到道具且沒被撞，每 COMBO_STEP 個加一次分；跳過危險物也有小獎勵
  const COMBO_STEP = 5, COMBO_BONUS = 5, JUMP_BONUS = 2;
  // 跳躍：初速與重力一起調高，起跳更快、落地更俐落（滯空約 0.65 秒）
  const JUMP_V = 780, GRAVITY = 2400;
  // 判定：危險物從進入 HAZARD_RANGE 到經過角色中心之間，只要有一刻離地超過 AIRBORNE 就算跳過；
  // 一直在地上、危險物到達中心才算撞到，落地永遠不會撞
  const AIRBORNE = 15, HAZARD_RANGE = 34, PICKUP_RANGE = 43;
  let currentStage = 0, stageBannerTimer = null;
  // 每顆心可承受一次石頭／木頭撞擊；改成 1 即回到「一撞就結束」
  const MAX_HEARTS = 3;
  // target：過關需要的分數，沒有距離或時間限制；心扣完就重來
  // bg：這關的背景（對應 backgrounds 的 id）
  // speed / gap：分數 0 → 達標之間的跑速與生成間隔；hazard：生成物中危險物比例；wall：一次擋住兩條路的機率
  const stages = [
    { code: 'STAGE 01', name: '森林入口', bg: 'original', target: 40, speed: [170, 210], gap: [1.25, 1.05], hazard: .5, wall: 0 },
    { code: 'STAGE 02', name: '迷路的小徑', bg: 'sunlit', target: 55, speed: [185, 230], gap: [1.15, .95], hazard: .55, wall: .08 },
    { code: 'STAGE 03', name: '深林區域', bg: 'fern', target: 70, speed: [195, 250], gap: [1.08, .88], hazard: .58, wall: .14, snake: true },
    { code: 'STAGE 04', name: '敖尹的足跡', bg: 'mist', target: 85, speed: [205, 265], gap: [1.0, .82], hazard: .6, wall: .2, snake: true },
    { code: 'FINAL', name: '找到敖尹！', bg: 'sunlit', target: 100, speed: [215, 285], gap: [.95, .76], hazard: .62, wall: .26, snake: true }
  ];
  // 教學關卡：不在關卡清單裡，用 currentStage = TUTORIAL(-1) 表示；物件照 tutorialSteps 的腳本出現
  const TUTORIAL = -1, TUTORIAL_KEY = 'forest-runner-tutorial';
  const tutorialStage = { code: '教學', name: '跟著提示動動看', bg: 'original', target: Infinity, speed: [165, 165], gap: [9, 9], hazard: 0, wall: 0 };
  const stageAt = (i) => i < 0 ? tutorialStage : stages[i];
  // trigger：物件離角色多近（px，負值＝還在前方）時暫停並跳出提示；玩家做對動作才繼續
  const tutorialSteps = [
    { make: 'pickup', kind: 'pancake', dir: -1, trigger: -210, text: '🥞 煎餅 <b>+10 分</b>！' },
    { make: 'pickup', kind: 'berry', dir: 1, trigger: -210, text: '🫐 藍莓 <b>+5</b>、🌰 橡果 <b>+1</b>' },
    { make: 'wall', kind: 'log', trigger: -80, text: '木頭、石頭撞到會少一顆 ❤' },
    { make: 'enemy', kind: 'bear', trigger: -200, text: '熊、蛇、毛毛蟲會<b>扣分</b>' },
    { make: 'trail' }
  ];
  const teachActions = {
    left: ['👈 點畫面<b>左半邊</b>，往左移', '鍵盤：←'], right: ['點畫面<b>右半邊</b>，往右移 👉', '鍵盤：→'],
    jump: ['按下方 <b>JUMP</b> 跳過去（跳過 +2 分）', '鍵盤：空白鍵'], move: ['點左邊或右邊，<b>換線閃開</b>', '鍵盤：← →']
  };
  let tutorial = null, pausedFrom = 'playing';
  // 星等 = 過關時剩下的 ❤ 數（最多 3 星）
  const SAVE_KEY = 'forest-runner-progress', SOUND_KEY = 'forest-runner-sound';
  function loadProgress() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { saved = null; }
    if (!saved || typeof saved !== 'object') saved = {};
    const list = (arr) => stages.map((_, i) => Math.max(0, Number(Array.isArray(arr) ? arr[i] : 0) || 0));
    return {
      version: 2,
      unlocked: Math.max(0, Math.min(stages.length - 1, Number(saved.unlocked) || 0)),
      // 舊版星等是用收集率算的，規則不同：保留解鎖進度，星等歸零重拿
      stars: saved.version === 2 ? list(saved.stars).map(s => Math.min(3, s)) : stages.map(() => 0)
    };
  }
  function saveProgress() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(progress)); } catch (e) { /* 無法存檔時仍可繼續遊玩 */ }
  }
  const progress = loadProgress();
  let objects = [], particles = [], floaters = [], toastTimer = null;
  const spriteSrc = { character: 'assets/character-sheet-pixel4.png', objects: 'assets/object-sheet-pixel4.png' };
  const art = {
    character: null, objects: null, // 由 loadSprites 載入
    background: null // 由 loadBackground 載入後，換成 makeSeamless 做好的無縫圖塊
  };
  // 背景圖的上下緣本來接不起來；把最底下一段淡入疊到最上面，就能同方向一直往下接，不必上下翻轉
  // mirror：再接一段左右鏡射的同一張圖（樹不會倒），兩段為一個循環，重複感少一半
  function makeSeamless(img, blendRatio = .12, mirror = false) {
    const w = img.naturalWidth, h = img.naturalHeight, blend = Math.round(h * blendRatio), seg = h - blend, count = mirror ? 2 : 1;
    const tile = document.createElement('canvas'); tile.width = w; tile.height = seg * count;
    const t = tile.getContext('2d');
    // 取出原圖的一段（可左右鏡射）
    const part = (flip, sy, sh) => {
      const c = document.createElement('canvas'); c.width = w; c.height = sh;
      const x = c.getContext('2d'); if (flip) { x.translate(w, 0); x.scale(-1, 1); }
      x.drawImage(img, 0, sy, w, sh, 0, 0, w, sh);
      return c;
    };
    for (let k = 0; k < count; k++) {
      t.drawImage(part(k % 2 === 1, 0, seg), 0, k * seg);
      // 把「上一段」沒用到的尾巴淡入疊在這一段的最上面，兩段之間就接得起來
      const strip = part(((k - 1 + count) % count) % 2 === 1, seg, blend), c = strip.getContext('2d');
      const fade = c.createLinearGradient(0, 0, 0, blend); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'destination-out'; c.fillStyle = fade; c.fillRect(0, 0, w, blend);
      t.drawImage(strip, 0, k * seg);
    }
    return tile;
  }
  const lanes = [-0.29, 0, 0.29];
  const backgrounds = [
    { id: 'original', name: '原版森林', src: 'assets/forest-loop.webp' },
    { id: 'sunlit', name: '暖陽疏林', src: 'assets/forest-sunlit.webp' },
    { id: 'fern', name: '蕨葉密林', src: 'assets/forest-fern.webp' },
    { id: 'mist', name: '薄霧森林', src: 'assets/forest-mist.webp' }
  ];
  // 下載圖片：失敗或 30 秒沒回應就重試，最多 3 次
  function loadImage(src, tries = 3) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const timer = setTimeout(() => fail(), 30000);
      const fail = () => {
        clearTimeout(timer); img.onload = img.onerror = null; img.src = '';
        if (tries <= 1) { reject(new Error(src)); return; }
        setTimeout(() => loadImage(src, tries - 1).then(resolve, reject), 800);
      };
      img.onload = () => { clearTimeout(timer); resolve(img); };
      img.onerror = fail;
      img.src = src;
    });
  }
  // 同一張圖只下載一次；失敗就忘掉，下次需要時重新下載
  const pending = {};
  function once(key, job) {
    return pending[key] = pending[key] || job().catch(e => { delete pending[key]; throw e; });
  }
  const loadSprites = () => Promise.all(['character', 'objects'].map(k => once(k, () => loadImage(spriteSrc[k]).then(img => { art[k] = img; }))));
  // 每關用哪張背景寫在 stages 的 bg；做好的無縫圖塊存起來，換關時不必重做
  const backgroundTiles = {};
  let backgroundWanted = 'original';
  function loadBackground(id) {
    const b = backgrounds.find(x => x.id === id) || backgrounds[0];
    return once('bg-' + b.id, () => loadImage(b.src).then(img => {
      backgroundTiles[b.id] = makeSeamless(img, b.blend, b.mirror);
      if (backgroundWanted === b.id) art.background = backgroundTiles[b.id];
    }));
  }
  function selectBackground(id) {
    backgroundWanted = id;
    if (backgroundTiles[id]) art.background = backgroundTiles[id];
    else loadBackground(id).catch(() => { /* 保留目前背景 */ });
  }
  const stageReady = (i) => !!(art.character && art.objects && backgroundTiles[stageAt(i).bg]);
  const loadStage = (i) => Promise.all([loadSprites(), loadBackground(stageAt(i).bg)]);
  // 先載角色、道具和首頁背景，好了再一張一張載其他關的背景，避免在手機上互相搶網路
  loadStage(0).catch(() => {}).then(async () => {
    for (const b of backgrounds) await loadBackground(b.id).catch(() => {});
  });
  const player = { lane: 1, x: 0, y: 0, targetX: 0, jump: 0, jumpV: 0, hurt: 0 };
  const pickupDefs = {
    pancake: { score: 10, label: '+10' }, berry: { score: 5, label: '+5' }, acorn: { score: 1, label: '+1' }, heart: { score: 0, label: '' }
  };
  const enemyDefs = {
    bear: { score: -5, label: '-5' }, snake: { score: -3, label: '-3' }, caterpillar: { score: -1, label: '-1' }
  };

  // 音效：用 WebAudio 即時合成，不需額外音檔
  const sound = { on: true, ac: null };
  try { sound.on = localStorage.getItem(SOUND_KEY) !== 'off'; } catch (e) { /* 預設開啟 */ }
  function tone(freq, dur, type = 'sine', vol = .06, slide = 0, delay = 0) {
    if (!sound.on) return;
    try {
      sound.ac = sound.ac || new (window.AudioContext || window.webkitAudioContext)();
      const ac = sound.ac, t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur);
    } catch (e) { /* 不支援音效時靜音遊玩 */ }
  }
  // 手機（尤其 iOS）只允許在手指點擊的當下啟動音效，所以每次觸碰都確認一次
  function unlockAudio() {
    if (!sound.on) return;
    try {
      sound.ac = sound.ac || new (window.AudioContext || window.webkitAudioContext)();
      if (sound.ac.state !== 'running') sound.ac.resume();
    } catch (e) { /* 不支援音效時靜音遊玩 */ }
    syncMusic(); // 瀏覽器要等玩家第一次點擊才准播音樂
  }
  ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach(n => addEventListener(n, unlockAudio, { capture: true, passive: true }));
  const sfx = {
    pickup: (big) => { tone(big ? 784 : 660, .08, 'triangle'); tone(big ? 1175 : 990, .12, 'triangle', .06, 0, .07); },
    jump: () => tone(340, .12, 'square', .03, 720),
    enemy: () => tone(220, .22, 'sawtooth', .05, 90),
    crash: () => tone(150, .4, 'square', .07, 45),
    combo: () => { tone(880, .07, 'triangle', .05); tone(1320, .14, 'triangle', .05, 0, .06); },
    heart: () => { tone(523, .1, 'sine', .07); tone(784, .2, 'sine', .07, 0, .09); },
    win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, .18, 'triangle', .06, 0, i * .11))
  };
  // 背景音樂：BGM208 Lumi（たう / bgmusic.jp），一直循環播放（選單、暫停、結束都不停）
  // 只有關掉音效，或切到別的分頁／App 時才暫停
  const music = Object.assign(new Audio('assets/audio/bgm-lumi.mp3'), { loop: true, preload: 'none', volume: .3 });
  music.addEventListener('ended', () => { music.currentTime = 0; syncMusic(); }); // 少數瀏覽器 loop 失效時補播
  function syncMusic() {
    const want = sound.on && !document.hidden;
    if (want && music.paused) music.play().catch(() => { /* 瀏覽器擋自動播放時，下次點擊再試 */ });
    if (!want && !music.paused) music.pause();
  }
  document.addEventListener('visibilitychange', syncMusic);
  function renderSoundButtons() {
    document.querySelectorAll('.sound-toggle').forEach(b => { b.textContent = sound.on ? '🔊 音效：開' : '🔇 音效：關'; });
  }
  function toggleSound() {
    sound.on = !sound.on;
    try { localStorage.setItem(SOUND_KEY, sound.on ? 'on' : 'off'); } catch (e) { /* 只影響本次 */ }
    renderSoundButtons(); if (sound.on) sfx.pickup(false);
    syncMusic();
  }

  function resize() {
    const box = canvas.getBoundingClientRect();
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = box.width; H = box.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    player.y = H * .73;
    player.targetX = laneX(player.lane);
    if (!player.x) player.x = player.targetX;
  }
  function laneX(lane) { return W * (.5 + lanes[lane]); }

  function reset(stageIndex = currentStage) {
    // 開場留 1.3 秒給關卡橫幅，避免一開始就撞上東西
    score = 0; speed = stageAt(stageIndex).speed[0]; spawnTimer = 1.3; objects = []; particles = []; floaters = [];
    backgroundOffset = 0; hearts = MAX_HEARTS; shake = 0; safeLane = 1; jumpBuffer = 0;
    combo = 0; bestCombo = 0; readyTimer = 0;
    tutorial = stageIndex < 0 ? { step: 0, wait: 1.6, obj: null, need: null } : null;
    ui.shell.classList.toggle('is-tutorial', stageIndex < 0);
    currentStage = stageIndex; ui.stageLabel.textContent = stageAt(currentStage).code;
    selectBackground(stageAt(currentStage).bg);
    player.lane = 1; player.x = player.targetX = laneX(1); player.jump = player.jumpV = player.hurt = 0;
    updateHUD();
  }
  // 圖還沒好就先顯示「載入中」，好了自動開始；中途按返回首頁就取消
  let loadingToken = 0;
  async function waitForStage(stageIndex) {
    const token = ++loadingToken;
    ui.loadingText.textContent = '森林準備中…'; ui.loadingRetry.hidden = true;
    ui.loading.classList.add('is-visible');
    try { await loadStage(stageIndex); } catch (e) {
      if (token !== loadingToken) return;
      ui.loadingText.textContent = '圖片下載失敗，請檢查網路後再試一次。';
      ui.loadingRetry.hidden = false; ui.loadingRetry.onclick = () => waitForStage(stageIndex);
      return;
    }
    if (token === loadingToken) startGame(stageIndex);
  }
  function startGame(stageIndex = currentStage) {
    blurFocus();
    if (!stageReady(stageIndex)) { closeOverlays(); waitForStage(stageIndex); return; }
    reset(stageIndex); state = 'playing'; closeOverlays(); enterStage(stageIndex); last = performance.now();
    syncMusic();
  }
  function closeOverlays() { loadingToken++; hideTeach(); [ui.loading, ui.start, ui.pauseScreen, ui.over, ui.finish, ui.select, ui.wallpaperScreen].forEach(e => e.classList.remove('is-visible')); }
  function showHome() { state = 'menu'; syncMusic(); closeOverlays(); renderStageSelect(); ui.start.classList.add('is-visible'); }
  function showStageSelect() { state = 'menu'; syncMusic(); closeOverlays(); renderStageSelect(); ui.select.classList.add('is-visible'); }
  function blurFocus() { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }
  function pauseGame() { if (state !== 'playing' && state !== 'ready' && state !== 'teach') return; pausedFrom = state; state = 'paused'; syncMusic(); ui.pauseScreen.classList.add('is-visible'); }
  // 繼續時先停 0.8 秒讓手指回到位置，不會一按繼續就撞上
  function resumeGame() {
    if (state !== 'paused') return;
    // 教學提示途中暫停：回到提示畫面繼續等玩家操作
    if (pausedFrom === 'teach' && tutorial) { blurFocus(); state = 'teach'; syncMusic(); ui.pauseScreen.classList.remove('is-visible'); return; }
    blurFocus(); state = 'ready'; syncMusic(); readyTimer = .8; ui.pauseScreen.classList.remove('is-visible'); last = performance.now();
    ui.stageBanner.textContent = '準備…'; ui.stageBanner.classList.add('show');
    clearTimeout(stageBannerTimer); stageBannerTimer = setTimeout(() => ui.stageBanner.classList.remove('show'), 800);
  }
  function gameOver() {
    if (state !== 'dying') return;
    state = 'over'; syncMusic();
    const stage = stageAt(currentStage);
    ui.finalScore.textContent = score; ui.finalDistance.textContent = Math.max(0, stage.target - score);
    ui.best.textContent = `${stage.code}｜${stage.name}｜目標 ${stage.target} 分`;
    setTimeout(() => ui.over.classList.add('is-visible'), 450);
  }
  function enterStage(index) {
    currentStage = index;
    const stage = stageAt(index);
    ui.stageLabel.textContent = stage.code;
    ui.stageBanner.innerHTML = `<small>${stage.code}</small><br>${stage.name}` + (index >= 0 ? `<br><small class="banner-tip">拿到 ${stage.target} 分就過關</small>` : '') + (index === 0 ? '<br><small class="banner-tip">← 點左半邊　點右半邊 →　下方按鈕跳躍</small>' : '');
    ui.stageBanner.classList.add('show');
    clearTimeout(stageBannerTimer);
    stageBannerTimer = setTimeout(() => ui.stageBanner.classList.remove('show'), 1700);
  }
  function finishGame() {
    if (state !== 'playing') return;
    state = 'won'; syncMusic();
    if (tutorial) {
      hideTeach();
      ui.winScore.textContent = score; ui.completeCode.textContent = '教學完成'; ui.completeTitle.textContent = '準備好了！';
      ui.completeMessage.textContent = '去森林裡找敖尹吧。'; ui.stars.hidden = true; ui.collect.textContent = '';
      ui.next.hidden = false; ui.next.textContent = '開始冒險'; ui.wallpaper.hidden = true;
      burst(player.x, player.y - 35, '#ffe28b', 24); sfx.win();
      setTimeout(() => ui.finish.classList.add('is-visible'), 450);
      return;
    }
    ui.stars.hidden = false; ui.next.textContent = '前往下一關';
    const stage = stageAt(currentStage), isLast = currentStage === stages.length - 1;
    const earned = Math.max(1, Math.min(3, hearts));
    progress.stars[currentStage] = Math.max(progress.stars[currentStage] || 0, earned);
    if (currentStage < stages.length - 1) progress.unlocked = Math.max(progress.unlocked, currentStage + 1);
    saveProgress();
    ui.winScore.textContent = score;
    ui.completeCode.textContent = `${stage.code} CLEAR`;
    ui.completeTitle.textContent = isLast ? '找到敖尹了！' : `${stage.name}完成！`;
    ui.completeMessage.textContent = isLast ? '敖尹在森林深處等著小煎餅。' : '下一段森林道路已經開啟。';
    ui.stars.textContent = `${'★'.repeat(earned)}${'☆'.repeat(3-earned)}`;
    ui.collect.textContent = `剩 ${hearts} 顆 ❤` + (bestCombo >= COMBO_STEP ? `｜最高 ${bestCombo} 連擊` : '') + (earned < 3 ? '｜不被撞到可得 3 星' : '');
    ui.next.hidden = currentStage >= stages.length - 1;
    // 最終關過關：送玩家一張桌布（過關後首頁也能再下載）
    ui.wallpaper.hidden = !isLast;
    burst(player.x, player.y - 35, '#ffe28b', 24);
    sfx.win();
    setTimeout(() => ui.finish.classList.add('is-visible'), 450);
  }
  function renderStageSelect() {
    ui.homeWallpaper.hidden = !(progress.stars[stages.length - 1] > 0);
    ui.stageGrid.innerHTML = stages.map((stage, index) => {
      const locked = index > progress.unlocked;
      const stars = progress.stars[index] || 0;
      const scoreText = `目標 ${stage.target} 分`;
      return `<button class="stage-option" data-stage="${index}" ${locked ? 'disabled' : ''}>
        <small>${stage.code}</small><strong>${stage.name}</strong>
        <span class="stage-meta"><span>${'★'.repeat(stars)}${'☆'.repeat(3-stars)}</span><span>${locked ? '通過前一關解鎖' : scoreText}</span></span>
        ${locked ? '<span class="stage-lock">🔒</span>' : ''}
      </button>`;
    }).join('');
    ui.stageGrid.querySelectorAll('.stage-option:not(:disabled)').forEach(button => {
      button.onclick = () => startGame(Number(button.dataset.stage));
    });
  }

  // ===== 教學關卡 =====
  function tutorialSeen() { try { return localStorage.getItem(TUTORIAL_KEY) === 'done'; } catch (e) { return true; } }
  function startTutorial() { try { localStorage.setItem(TUTORIAL_KEY, 'done'); } catch (e) { /* 下次仍會再出現 */ } startGame(TUTORIAL); }
  function hideTeach() {
    ui.teachTip.classList.remove('show'); ui.teachZone.className = 'teach-zone'; ui.jumpBtn.classList.remove('teach-pulse');
  }
  // 暫停遊戲、顯示提示，等玩家做出 need 指定的動作
  function askTutorial(need, text) {
    state = 'teach'; tutorial.need = need;
    const [action, keys] = teachActions[need], desktop = window.matchMedia && matchMedia('(pointer: fine)').matches;
    ui.teachTip.innerHTML = `${text}<br>${action}` + (desktop ? `<small>${keys}</small>` : '');
    ui.teachTip.classList.add('show');
    const zone = need === 'left' ? 'left' : need === 'right' ? 'right' : need === 'move' ? (player.lane === 0 ? 'right' : player.lane === 2 ? 'left' : 'both') : '';
    ui.teachZone.className = 'teach-zone' + (zone ? ' ' + zone : '');
    ui.jumpBtn.classList.toggle('teach-pulse', need === 'jump');
  }
  // 提示中做對了回傳 true 並讓遊戲繼續；做錯就晃一下提示框
  function answerTutorial(ok) {
    if (!ok) { ui.teachTip.classList.remove('nudge'); void ui.teachTip.offsetWidth; ui.teachTip.classList.add('nudge'); return false; }
    hideTeach(); state = 'playing'; last = performance.now(); showToast('很好！');
    return true;
  }
  function updateTutorial(dt) {
    const t = tutorial, step = tutorialSteps[t.step];
    if (!t.obj) {
      t.wait -= dt; if (t.wait > 0) return;
      if (!step) { finishGame(); return; }
      const make = (type, kind, lane, y = -90) => { const o = { type, kind, lane, y, hit: false, phase: 0 }; objects.push(o); return o; };
      if (step.make === 'pickup') {
        // 放在角色旁邊那一線；角色已經靠邊就換另一側，提示文字會跟著實際方向
        let dir = step.dir; if (player.lane + dir < 0 || player.lane + dir > 2) dir = -dir;
        t.obj = make('pickup', step.kind, player.lane + dir);
      } else if (step.make === 'wall') { [0, 1, 2].forEach(l => { t.obj = make('obstacle', step.kind, l); }); }
      else if (step.make === 'enemy') t.obj = make('enemy', step.kind, player.lane);
      else { for (let i = 0; i < 3; i++) make('pickup', 'acorn', player.lane, -90 - i * 62); t.step++; t.wait = 4.2; }
      return;
    }
    const dy = t.obj.y - player.y;
    if (dy < step.trigger) return;
    // 玩家剛好自己在空中：等落地再問；如果已經自己跳過去了就不問
    if (step.make === 'wall' && player.jump > 0 && dy < 40) return;
    let need = null;
    if (step.make === 'wall') { if (dy < 40) need = 'jump'; }
    else if (step.make === 'pickup') { if (t.obj.lane !== player.lane) need = t.obj.lane < player.lane ? 'left' : 'right'; }
    else if (t.obj.lane === player.lane) need = 'move';
    t.obj = null; t.step++; t.wait = 2.4;
    if (need) askTutorial(need, step.text);
  }

  function move(dir) {
    if (state === 'teach') {
      const need = tutorial.need, target = player.lane + dir;
      if (!answerTutorial((need === 'left' && dir < 0) || (need === 'right' && dir > 0) || (need === 'move' && target >= 0 && target <= 2))) return;
    }
    if (state !== 'playing') return;
    player.lane = Math.max(0, Math.min(2, player.lane + dir));
    player.targetX = laneX(player.lane);
  }
  // 落地前一小段時間按跳也會記住，落地立刻起跳
  function jump() {
    if (state === 'teach' && !answerTutorial(tutorial.need === 'jump')) return;
    if (state === 'playing') jumpBuffer = .25;
  }
  function doJump() { player.jumpV = JUMP_V; player.jump = 1; jumpBuffer = 0; burst(player.x, player.y + 24, '#e9efcf', 5); sfx.jump(); }
  function randomHazard(stage) {
    if (Math.random() < .5) { const r = Math.random(); return { type: 'enemy', kind: stage.snake && r < .3 ? 'snake' : r < .62 ? 'bear' : 'caterpillar' }; }
    return { type: 'obstacle', kind: Math.random() < .54 ? 'rock' : 'log' };
  }
  // 活路：safeLane 永遠不放危險物；每次最多往旁邊挪一格，兩排之間的距離足夠換線
  function spawnObject() {
    const stage = stageAt(currentStage);
    if (Math.random() < .3) safeLane = Math.max(0, Math.min(2, safeLane + (Math.random() < .5 ? -1 : 1)));
    const others = [0, 1, 2].filter(l => l !== safeLane);
    let lane;
    if (Math.random() < stage.hazard) {
      const hazardLanes = Math.random() < stage.wall ? others : [others[Math.floor(Math.random() * 2)]];
      hazardLanes.forEach(l => objects.push({ ...randomHazard(stage), lane: l, y: -90, hit: false, phase: 0 }));
      lane = hazardLanes[0];
    } else if (hearts < MAX_HEARTS && Math.random() < .12) {
      // 少了心才會出現補心，放在活路上保證拿得到
      lane = safeLane;
      objects.push({ type: 'pickup', kind: 'heart', lane, y: -90, hit: false, phase: 0 });
    } else if (Math.random() < .3) {
      // 橡果路線：沿著活路排一串，順便提示安全的走法
      lane = safeLane;
      for (let i = 0; i < 3; i++) objects.push({ type: 'pickup', kind: 'acorn', lane, y: -90 - i * 62, hit: false, phase: i * .9 });
      return .3; // 路線比較長，下一排晚一點出現
    } else {
      const r = Math.random(); lane = Math.floor(Math.random() * 3);
      objects.push({ type: 'pickup', kind: r < .19 ? 'pancake' : r < .52 ? 'berry' : 'acorn', lane, y: -90, hit: false, phase: Math.random() * 6.28 });
    }
    if (Math.random() < .24) {
      const openLane = (lane + (Math.random() < .5 ? 1 : 2)) % 3;
      const pk = Math.random() < .3 ? 'berry' : 'acorn';
      objects.push({ type: 'pickup', kind: pk, lane: openLane, y: -150, hit: false, phase: 0 });
    }
    return 0;
  }

  function update(dt) {
    time += dt;
    shake = Math.max(0, shake - dt);
    if (state === 'dying') { player.hurt = Math.max(0, player.hurt - dt); updateParticles(dt); return; }
    if (state === 'ready') { readyTimer -= dt; if (readyTimer <= 0) state = 'playing'; return; }
    if (state !== 'playing') return;
    const stage = stageAt(currentStage);
    const tileHeight = art.background ? W * art.background.height / art.background.width : H;
    backgroundOffset += speed * dt * .38;
    while (backgroundOffset >= tileHeight) backgroundOffset -= tileHeight;
    // 難度跟著分數進度走：越接近目標越快
    const p = Math.max(0, Math.min(1, score / stage.target));
    speed = stage.speed[0] + (stage.speed[1] - stage.speed[0]) * p;
    player.x += (player.targetX - player.x) * Math.min(1, dt * 13);
    if (jumpBuffer > 0) { jumpBuffer -= dt; if (player.jump <= 0 && player.jumpV <= 0) doJump(); }
    if (player.jump > 0 || player.jumpV > 0) {
      player.jump += player.jumpV * dt;
      player.jumpV -= GRAVITY * dt;
      if (player.jump <= 0) { player.jump = 0; player.jumpV = 0; }
    }
    player.hurt = Math.max(0, player.hurt - dt);
    if (tutorial) { updateTutorial(dt); if (state !== 'playing') { updateHUD(); return; } }
    else spawnTimer -= dt;
    if (!tutorial && spawnTimer <= 0) { const extra = spawnObject(); spawnTimer = stage.gap[0] + (stage.gap[1] - stage.gap[0]) * p + Math.random() * .3 + extra; }

    for (const o of objects) {
      o.y += speed * dt;
      o.phase += dt * 4;
      if (!o.hit && !o.cleared && o.lane === player.lane) {
        const dy = o.y - player.y;
        if (o.type === 'pickup') { if (Math.abs(dy) < PICKUP_RANGE) collide(o); }
        else if (dy > -HAZARD_RANGE && dy < HAZARD_RANGE) {
          if (player.jump > AIRBORNE) { o.cleared = true; score += JUMP_BONUS; floatText(player.x, player.y - player.jump - 70, `跳過！+${JUMP_BONUS}`, '#dff3c4'); }
          else if (dy >= 0) collide(o);
        }
      }
      if (state !== 'playing') break;
    }
    objects = objects.filter(o => o.y < H + 130 && !o.remove);
    updateParticles(dt);
    updateHUD();
    if (!tutorial && state === 'playing' && score >= stage.target) finishGame();
  }
  function updateParticles(dt) {
    particles.forEach(p => { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 170 * dt; p.life -= dt; });
    particles = particles.filter(p => p.life > 0);
    floaters.forEach(f => { f.y -= 55 * dt; f.life -= dt; });
    floaters = floaters.filter(f => f.life > 0);
  }

  function collide(o) {
    if (o.type === 'pickup') {
      o.hit = o.remove = true;
      if (o.kind === 'heart') {
        hearts = Math.min(MAX_HEARTS, hearts + 1);
        floatText(laneX(o.lane), o.y - 30, '❤ +1', '#ffb3ad'); burst(laneX(o.lane), o.y, '#ff9c94', 12); sfx.heart();
        return;
      }
      const base = pickupDefs[o.kind].score;
      score += base;
      floatText(laneX(o.lane), o.y - 30, pickupDefs[o.kind].label, '#fff1b0'); burst(laneX(o.lane), o.y, '#ffe08b', 10);
      combo++; bestCombo = Math.max(bestCombo, combo);
      if (combo % COMBO_STEP === 0) {
        score += COMBO_BONUS; floatText(player.x, player.y - 105, `${combo} 連擊 +${COMBO_BONUS}`, '#ffd98a'); sfx.combo();
        ui.combo.classList.add('pop'); setTimeout(() => ui.combo.classList.remove('pop'), 160);
      } else sfx.pickup(o.kind === 'pancake');
    } else {
      o.hit = true;
      if (player.hurt > 0) return; // 受傷後短暫無敵，閃爍期間直接穿過
      combo = 0;
      if (o.type === 'enemy') {
        score = Math.max(0, score + enemyDefs[o.kind].score); floatText(player.x, player.y - 70, enemyDefs[o.kind].label, '#ffb3a6');
        player.hurt = .75; shake = .18; burst(player.x, player.y, '#ef9181', 8); sfx.enemy();
      } else if (tutorial) {
        // 教學關卡撞到不扣心，只提醒
        shake = .25; player.hurt = 1; burst(player.x, player.y, '#ef9181', 10); sfx.crash(); showToast('正式關卡撞到會少一顆 ❤', true);
      } else {
        hearts--; shake = .35; player.hurt = 1.2; burst(player.x, player.y, '#ef9181', 12); sfx.crash();
        if (navigator.vibrate) navigator.vibrate(hearts > 0 ? 80 : 200);
        updateHUD();
        if (hearts <= 0) {
          // 立刻進入 dying，避免在延遲期間暫停或過關而躲掉這次死亡
          state = 'dying'; showToast('撞到障礙物！', true); setTimeout(gameOver, 240);
        } else showToast(hearts === 1 ? '小心！只剩最後一顆心' : '撞到了！按跳躍可以越過', true);
      }
    }
  }
  function updateHUD() {
    const stage = stageAt(currentStage);
    ui.score.textContent = score; ui.goal.textContent = stage.target;
    ui.progress.style.width = `${Math.max(0, Math.min(100, score / stage.target * 100))}%`;
    ui.hearts.textContent = '❤'.repeat(Math.max(0, hearts)) + '♡'.repeat(Math.max(0, MAX_HEARTS - hearts));
    ui.hearts.hidden = MAX_HEARTS <= 1;
    ui.combo.textContent = combo >= 2 ? `連擊 ×${combo}` : ''; ui.combo.classList.toggle('show', combo >= 2);
  }
  function showToast(text, bad) {
    clearTimeout(toastTimer); ui.toast.textContent = text; ui.toast.style.color = bad ? '#9f433b' : '#48683e'; ui.toast.classList.add('show');
    toastTimer = setTimeout(() => ui.toast.classList.remove('show'), 1100);
  }
  function floatText(x, y, text, color) { floaters.push({ x, y, text, color, life: .8 }); }
  function burst(x, y, color, count) { for (let i = 0; i < count; i++) particles.push({ x, y, color, vx: (Math.random()-.5)*150, vy: -50-Math.random()*120, life: .45+Math.random()*.3, size: 3+Math.random()*4 }); }

  function roundedRect(x,y,w,h,r,fill) { ctx.beginPath(); ctx.roundRect(x,y,w,h,r); ctx.fillStyle=fill; ctx.fill(); }
  function drawGround() {
    if (art.background) {
      const tileHeight = W * art.background.height / art.background.width;
      ctx.imageSmoothingEnabled = false;
      // 每張都同方向；取整數位置並多畫 1px，避免圖塊之間出現細縫
      for (let y = Math.floor(backgroundOffset % tileHeight - tileHeight); y < H; y += tileHeight) {
        ctx.drawImage(art.background, 0, Math.floor(y), W, Math.ceil(tileHeight) + 1);
      }
    } else {
      ctx.fillStyle = '#91a876'; ctx.fillRect(0,0,W,H);
    }
    const grad = ctx.createLinearGradient(0,0,W,0); grad.addColorStop(0,'rgba(24,53,35,.14)'); grad.addColorStop(.22,'rgba(255,255,220,0)'); grad.addColorStop(.5,'rgba(245,238,180,.05)'); grad.addColorStop(.78,'rgba(255,255,220,0)'); grad.addColorStop(1,'rgba(24,53,35,.14)'); ctx.fillStyle=grad; ctx.fillRect(0,0,W,H);
    ctx.strokeStyle='rgba(247,240,195,.11)'; ctx.lineWidth=2; ctx.setLineDash([5,22]);
    for (let i=1;i<3;i++){ctx.beginPath();ctx.moveTo(W*(.5+(i-1.5)*.29),0);ctx.lineTo(W*(.5+(i-1.5)*.29),H);ctx.stroke();} ctx.setLineDash([]);
  }
  function drawObject(o) {
    const x=laneX(o.lane), y=o.y + (o.type==='pickup'?Math.sin(o.phase)*5:0); ctx.save(); ctx.translate(x,y);
    if(o.hit) ctx.globalAlpha=.3;
    if (o.kind === 'heart') {
      // 道具圖沒有愛心，用像素方塊畫一顆
      const px = 6, rows = ['0110110', '1111111', '1111111', '0111110', '0011100', '0001000'], pulse = 1 + Math.sin(o.phase * 1.5) * .08;
      ctx.scale(pulse, pulse);
      ctx.fillStyle = 'rgba(34,49,38,.25)'; ctx.beginPath(); ctx.ellipse(0, 30, 20, 6, 0, 0, 7); ctx.fill();
      rows.forEach((row, r) => [...row].forEach((c, i) => { if (c === '1') { ctx.fillStyle = r === 1 && i === 1 ? '#ffd9d4' : '#f0655f'; ctx.fillRect((i - 3.5) * px, (r - 3) * px, px, px); } }));
      ctx.restore(); return;
    }
    const spriteIndex = { pancake:0, berry:1, acorn:2, bear:3, snake:4, caterpillar:5, rock:6, log:7 }[o.kind];
    if (art.objects && spriteIndex !== undefined) {
      const sw = art.objects.naturalWidth / 3, sh = art.objects.naturalHeight / 3;
      const sx = (spriteIndex % 3) * sw, sy = Math.floor(spriteIndex / 3) * sh;
      let dw = o.type === 'pickup' ? 112 : o.type === 'enemy' ? 142 : 155;
      let dh = dw * sh / sw;
      if (o.kind === 'bear') { dw = 150; dh = 112; }
      if (o.kind === 'snake') { dw = 150; dh = 100; }
      if (o.kind === 'caterpillar') { dw = 164; dh = 102; }
      if (o.kind === 'log') { dw = 175; dh = 108; }
      // 道具圖是像素風，關掉平滑才不會糊
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(art.objects, sx, sy, sw, sh, -dw/2, -dh/2, dw, dh);
      ctx.restore();
      return;
    }
    if(o.kind==='pancake'){for(let i=0;i<3;i++)roundedRect(-25,-6-i*7,50,13,7,i===2?'#efb35f':'#bd7441');ctx.fillStyle='#f8d67c';ctx.beginPath();ctx.arc(3,-23,6,0,7);ctx.fill();}
    if(o.kind==='berry'){ctx.fillStyle='#674b9b';[[-12,-4],[1,-8],[13,-1],[-4,7],[9,9]].forEach(([a,b])=>{ctx.beginPath();ctx.arc(a,b,10,0,7);ctx.fill();});ctx.strokeStyle='#496347';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(0,-14);ctx.lineTo(7,-23);ctx.stroke();}
    if(o.kind==='acorn'){ctx.fillStyle='#985d38';ctx.beginPath();ctx.ellipse(0,2,14,18,0,0,7);ctx.fill();ctx.fillStyle='#59432f';ctx.beginPath();ctx.ellipse(0,-9,16,7,0,0,7);ctx.fill();ctx.fillRect(-2,-20,4,7);}
    if(o.kind==='bear'){ctx.fillStyle='#70523d';ctx.beginPath();ctx.arc(-17,-21,10,0,7);ctx.arc(17,-21,10,0,7);ctx.fill();roundedRect(-28,-24,56,54,20,'#765840');ctx.fillStyle='#d5b695';ctx.beginPath();ctx.ellipse(0,5,15,12,0,0,7);ctx.fill();ctx.fillStyle='#292820';ctx.beginPath();ctx.arc(0,0,4,0,7);ctx.fill();ctx.fillRect(-12,-12,4,5);ctx.fillRect(8,-12,4,5);}
    if(o.kind==='caterpillar'||o.kind==='snake'){[-22,-10,2,14,25].forEach((a,i)=>{ctx.fillStyle=i===4?'#9cad67':'#c0ca78';ctx.beginPath();ctx.arc(a,Math.sin(i)*5,11,0,7);ctx.fill();});ctx.fillStyle='#3a3c31';ctx.fillRect(22,-5,3,4);ctx.fillRect(29,-5,3,4);}
    if(o.kind==='rock'){ctx.fillStyle='#727c78';ctx.beginPath();ctx.moveTo(-31,21);ctx.lineTo(-24,-4);ctx.lineTo(-7,-24);ctx.lineTo(18,-18);ctx.lineTo(32,20);ctx.closePath();ctx.fill();ctx.fillStyle='#9aa39b';ctx.beginPath();ctx.moveTo(-20,-2);ctx.lineTo(-7,-18);ctx.lineTo(5,-14);ctx.closePath();ctx.fill();}
    if(o.kind==='log'){roundedRect(-36,-17,72,34,12,'#79583f');ctx.strokeStyle='#4f3e31';ctx.lineWidth=4;ctx.beginPath();ctx.arc(-25,0,11,0,7);ctx.stroke();ctx.beginPath();ctx.moveTo(-5,-15);ctx.lineTo(5,15);ctx.moveTo(18,-15);ctx.lineTo(28,12);ctx.stroke();}
    ctx.restore();
  }
  function drawPlayer() {
    ctx.save();ctx.translate(player.x,player.y-player.jump);if(player.hurt>0&&Math.floor(player.hurt*12)%2===0)ctx.globalAlpha=.35;
    ctx.fillStyle='rgba(34,49,38,.22)';ctx.beginPath();ctx.ellipse(0,35+player.jump,27-Math.min(12,player.jump/8),8,0,0,7);ctx.fill();
    const bob=state==='playing'?Math.sin(time*10)*2:0;ctx.translate(0,bob);
    if (art.character) {
      const sw = art.character.naturalWidth / 2, sh = art.character.naturalHeight;
      const delta = player.targetX - player.x;
      // 第 1 格背面、第 2 格朝左側面；往右時把朝左的側面水平翻轉
      const frame = Math.abs(delta) > 3 ? 1 : 0;
      if (delta > 3) ctx.scale(-1, 1);
      const dh = 112, dw = dh * sw / sh;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(art.character, frame * sw, 0, sw, sh, -dw/2, -dh + 36, dw, dh);
      ctx.restore();
      return;
    }
    ctx.strokeStyle='#222a27';ctx.lineWidth=8;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(-10,18);ctx.lineTo(-13,31);ctx.moveTo(10,18);ctx.lineTo(13,31);ctx.stroke();
    roundedRect(-18,-5,36,29,8,'#e9e4d6');roundedRect(-18,11,36,14,3,'#333b38');
    ctx.fillStyle='#242b2c';ctx.beginPath();ctx.arc(0,-24,27,0,7);ctx.fill();ctx.beginPath();ctx.moveTo(-24,-28);ctx.quadraticCurveTo(-37,-3,-25,8);ctx.lineTo(-14,-16);ctx.fill();ctx.beginPath();ctx.moveTo(19,-36);ctx.quadraticCurveTo(38,-25,29,10);ctx.quadraticCurveTo(20,2,12,-12);ctx.fill();
    ctx.fillStyle='#f2cfbf';ctx.beginPath();ctx.ellipse(0,-19,18,16,0,0,7);ctx.fill();ctx.fillStyle='#282c2c';ctx.fillRect(-8,-21,3,5);ctx.fillRect(6,-21,3,5);ctx.fillStyle='#31383a';ctx.beginPath();ctx.arc(0,-47,13,0,7);ctx.fill();
    ctx.restore();
  }
  function drawFloaters() {
    ctx.save(); ctx.textAlign='center'; ctx.font='900 24px ui-rounded, "Noto Sans TC", "Microsoft JhengHei", sans-serif'; ctx.lineWidth=5; ctx.strokeStyle='rgba(30,43,35,.75)';
    floaters.forEach(f=>{ctx.globalAlpha=Math.min(1,f.life*2.5);ctx.strokeText(f.text,f.x,f.y);ctx.fillStyle=f.color;ctx.fillText(f.text,f.x,f.y);});
    ctx.restore();
  }
  function draw() {
    ctx.clearRect(0,0,W,H); ctx.save();
    if (shake > 0) ctx.translate((Math.random()-.5)*shake*30, (Math.random()-.5)*shake*30);
    drawGround();const tints=['rgba(226,191,112,.02)','rgba(102,132,104,.05)','rgba(25,55,43,.13)','rgba(82,55,79,.10)','rgba(247,210,115,.08)'];ctx.fillStyle=tints[currentStage]||'rgba(0,0,0,0)';ctx.fillRect(-20,-20,W+40,H+40);objects.slice().sort((a,b)=>a.y-b.y).forEach(drawObject);drawPlayer();particles.forEach(p=>{ctx.globalAlpha=Math.max(0,p.life*2);ctx.fillStyle=p.color;ctx.fillRect(p.x-p.size/2,p.y-p.size/2,p.size,p.size);});ctx.globalAlpha=1;drawFloaters();
    ctx.restore();
  }
  function loop(now) { const dt=Math.min(.035,(now-last)/1000||0);last=now;requestAnimationFrame(loop);update(dt);draw(); }

  // 第一次玩（沒有任何進度）先進教學關卡
  $('continueBtn').onclick=()=>(!tutorialSeen()&&progress.unlocked===0&&!progress.stars[0])?startTutorial():startGame(progress.unlocked);
  $('tutorialBtn').onclick=startTutorial;
  $('stageSelectBtn').onclick=showStageSelect;
  $('stageBackBtn').onclick=showHome;
  $('restartBtn').onclick=()=>startGame(currentStage);
  $('restartPauseBtn').onclick=()=>startGame(currentStage);
  $('pauseHomeBtn').onclick=showStageSelect;
  $('gameOverHomeBtn').onclick=showStageSelect;
  $('finishHomeBtn').onclick=showStageSelect;
  document.querySelectorAll('.go-home').forEach(b => { b.onclick = showHome; });
  // 桌布：先跳出大圖（手機長按存相簿），也附下載按鈕；關閉後回到原本畫面
  ui.wallpaper.onclick = ui.homeWallpaper.onclick = () => {
    const img = $('wallpaperImage'); if (!img.getAttribute('src') || (img.complete && !img.naturalWidth)) img.src = img.dataset.src; // 打開時才下載
    ui.wallpaperScreen.classList.add('is-visible');
  };
  $('wallpaperCloseBtn').onclick = () => ui.wallpaperScreen.classList.remove('is-visible');
  $('nextStageBtn').onclick=()=>startGame(Math.min(stages.length-1,currentStage+1));
  $('resumeBtn').onclick=resumeGame;ui.pause.onclick=()=>{blurFocus();state==='paused'?resumeGame():pauseGame();};
  document.querySelectorAll('.sound-toggle').forEach(b=>b.onclick=toggleSound); renderSoundButtons();
  addEventListener('keydown',e=>{
    if (e.target instanceof HTMLElement && e.target.closest('select, input, textarea')) return;
    const k=e.key.length===1?e.key.toLowerCase():e.key;
    // 焦點在按鈕上時，Enter／空白鍵交給那顆按鈕自己處理，不搶走
    const onButton=e.target instanceof HTMLElement&&!!e.target.closest('button');
    if(onButton&&(k==='Enter'||k===' '))return;
    if(['ArrowLeft','ArrowRight','ArrowUp',' '].includes(k))e.preventDefault();
    if(k==='ArrowLeft'||k==='a')move(-1);if(k==='ArrowRight'||k==='d')move(1);if(k===' '||k==='ArrowUp'||k==='w')jump();
    if(k==='Escape'||k==='p')state==='paused'?resumeGame():pauseGame();
    // 選單畫面按 Enter 直接按下該畫面的主要按鈕
    if(k==='Enter'&&state!=='playing'){const btn=document.querySelector('.overlay.is-visible .primary-button:not([hidden])');if(btn){e.preventDefault();btn.click();}}
  });
  // 點畫面左半邊往左一格、右半邊往右一格，按下瞬間就移動；跳躍用底部按鈕
  canvas.addEventListener('pointerdown',e=>{e.preventDefault();const box=canvas.getBoundingClientRect();move(e.clientX-box.left<box.width/2?-1:1);});
  const jumpBtn=$('jumpBtn');
  jumpBtn.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();jumpBtn.classList.add('is-pressed');jump();});
  ['pointerup','pointercancel','pointerleave'].forEach(n=>jumpBtn.addEventListener(n,()=>jumpBtn.classList.remove('is-pressed')));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pauseGame();});
  const heartCount=$('heartCount');if(heartCount)heartCount.textContent=MAX_HEARTS;
  addEventListener('resize',resize);resize();renderStageSelect();requestAnimationFrame(loop);
})();
