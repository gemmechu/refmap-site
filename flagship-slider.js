(() => {
  const panel = document.getElementById('stage2-comparison');
  if (!panel) return;

  const experiment = document.getElementById('flagship-experiment');
  const experimentTitle = document.getElementById('flagship-experiment-title');
  const experimentNote = document.getElementById('flagship-experiment-note');
  const scene = document.getElementById('flagship-scene');
  const lighting = document.getElementById('flagship-lighting');
  const leftSelect = document.getElementById('flagship-left');
  const rightSelect = document.getElementById('flagship-right');
  const inputImage = document.getElementById('flagship-input');
  const results = document.getElementById('flagship-results');
  const resultsName = document.getElementById('flagship-results-name');
  const resultsSplit = document.getElementById('flagship-results-split');
  const reflectanceHeading = document.getElementById('flagship-reflectance-heading');
  const resultImages = [...results.querySelectorAll('img[data-result-file]')];
  const wipe = document.getElementById('flagship-wipe');
  const divider = document.getElementById('flagship-range');
  const leftVideo = document.getElementById('flagship-left-video');
  const rightVideo = document.getElementById('flagship-right-video');
  const leftLabel = document.getElementById('flagship-left-label');
  const rightLabel = document.getElementById('flagship-right-label');
  const status = document.getElementById('flagship-status');
  const play = document.getElementById('flagship-play');
  const timeline = document.getElementById('flagship-timeline');
  const readout = document.getElementById('flagship-yaw');
  const videos = [leftVideo, rightVideo];
  const fps = 12;
  const frameCount = 36;
  const selected = group => group.querySelector('[aria-pressed="true"]');
  const value = group => selected(group).dataset.value;
  const label = group => selected(group).dataset.label || selected(group).textContent.trim();
  const experiments = {
    initialization: {
      prefix: 'flagship-',
      title: 'Stage 2 · Learned initialization',
      note: 'Compare direct latent fitting with fitting initialized by a learned encoder that takes RGB observations as input and outputs a latent vector. Both use the same frozen VAE, Sunset observations, and total fitting time.',
      methods: [
        { key: 'without', text: 'Without init', label: 'Without learned init' },
        { key: 'with', text: 'With init', label: 'With learned init' },
        { key: 'gt', text: 'GT', label: 'GT' }
      ],
      defaultLeft: 0
    },
    resolution: {
      prefix: 'flagship32-',
      title: 'Stage 2 · Angular resolution',
      note: 'Compare 512 (16×32) and 2,048 (32×64) lighting directions per pixel to test angular detail. Both use learned initialization and the same Sunset observations.',
      methods: [
        { key: '16x32', text: '16×32', label: '16×32' },
        { key: '32x64', text: '32×64', label: '32×64' },
        { key: 'gt', text: 'GT', label: 'GT' }
      ],
      defaultLeft: 1
    },
    xyz: {
      prefix: 'flagshipxyz-',
      title: 'Stage 2 · Z vs XYZ rotation',
      note: 'Compare Z (yaw-only) lighting rotations with XYZ (yaw, pitch, and roll) rotations. Both use 135 Sunset observations and 45 held-out orientations.',
      methods: [
        { key: 'z', text: 'Z', label: 'Z rotation' },
        { key: 'xyz', text: 'XYZ', label: 'XYZ rotation' },
        { key: 'gt', text: 'GT', label: 'GT' }
      ],
      defaultLeft: 1
    },
    mixed: {
      prefix: 'flagshipmixed-',
      title: 'Stage 2 · Synthetic only vs mixed VAE',
      note: 'Compare a VAE trained on synthetic data alone with one trained on a mixture of synthetic and real data (70% synthetic and 30% real POLAR pixels). Both use the same learned initializer and XYZ Sunset observations.',
      methods: [
        { key: 'current', text: 'Synthetic only', label: 'Synthetic only VAE' },
        { key: 'mixed', text: 'Mixed VAE', label: 'Mixed VAE · 70/30' },
        { key: 'gt', text: 'GT', label: 'GT' }
      ],
      defaultLeft: 1
    }
  };
  const currentExperiment = () => experiments[value(experiment)];

  let loadId = 0;
  let ready = false;
  let active = false;
  let wantsPlayback = true;
  let animationId = 0;
  let resultsPath = null;

  function pauseBoth() {
    videos.forEach(video => video.pause());
    cancelAnimationFrame(animationId);
    animationId = 0;
    play.textContent = 'Play';
  }

  function updateTime() {
    const frame = Math.min(frameCount - 1, Math.floor(leftVideo.currentTime * fps));
    timeline.value = String(frame);
    readout.value = `${frame * 10}°`;
  }

  function synchronize() {
    if (!active || !ready || !wantsPlayback || leftVideo.paused) {
      animationId = 0;
      return;
    }
    if (!rightVideo.seeking && Math.abs(leftVideo.currentTime - rightVideo.currentTime) > 1 / fps) {
      rightVideo.currentTime = leftVideo.currentTime;
    }
    updateTime();
    animationId = requestAnimationFrame(synchronize);
  }

  async function startBoth() {
    if (!active || !ready || !wantsPlayback) return;
    rightVideo.currentTime = leftVideo.currentTime;
    const currentLoad = loadId;
    try {
      await Promise.all(videos.map(video => video.play()));
      if (currentLoad !== loadId || !active || !wantsPlayback) return;
      play.textContent = 'Pause';
      if (!animationId) animationId = requestAnimationFrame(synchronize);
    } catch {
      if (currentLoad !== loadId) return;
      wantsPlayback = false;
      pauseBoth();
    }
  }

  function waitForMetadata(video) {
    return new Promise((resolve, reject) => {
      const onReady = () => { cleanup(); resolve(); };
      const onError = () => { cleanup(); reject(new Error('Video unavailable')); };
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', onReady);
        video.removeEventListener('error', onError);
      };
      video.addEventListener('loadedmetadata', onReady, { once: true });
      video.addEventListener('error', onError, { once: true });
      video.load();
      if (video.readyState >= 1) onReady();
    });
  }

  function configureExperiment() {
    const mode = currentExperiment();
    experimentTitle.textContent = mode.title;
    experimentNote.textContent = mode.note;
    for (const [group, defaultIndex] of [[leftSelect, mode.defaultLeft], [rightSelect, 2]]) {
      [...group.querySelectorAll('button[data-value]')].forEach((button, index) => {
        const method = mode.methods[index];
        button.dataset.value = method.key;
        button.dataset.label = method.label;
        button.textContent = method.text;
        button.setAttribute('aria-pressed', String(index === defaultIndex));
      });
    }
  }

  function updateResults(sceneKey, path) {
    if (resultsPath === path) return;
    resultsPath = path;
    const mode = currentExperiment();
    const sceneLabel = label(scene);
    resultsName.textContent = sceneLabel + ' · Results';
    const split = selected(scene).dataset.split;
    const seen = split === 'train';
    resultsSplit.className = 'scene-split scene-split--' + (seen ? 'train' : 'test');
    resultsSplit.textContent = seen ? 'Train' : 'Test';
    resultsSplit.title = seen ? 'Seen during Stage 1 training' : 'Held out from Stage 1 training (' + split + ' split)';
    reflectanceHeading.textContent = sceneKey === 'polar028'
      ? 'Reflectance maps · 5 × 5 samples (measured directions)'
      : 'Reflectance maps · 5 × 5 samples';
    for (const image of resultImages) {
      let file = image.dataset.resultFile;
      let description = 'Directional reflectance maps at 25 sampled pixels';
      if (file !== 'reflectance.png') {
        const match = file.match(/^(.*)-(without|with|gt)\.png$/);
        const index = ['without', 'with', 'gt'].indexOf(match[2]);
        const method = mode.methods[index];
        file = match[1] + '-' + method.key + '.png';
        const lightingLabel = image.dataset.description.split(' · ')[0];
        description = lightingLabel + ' · ' + method.text;
        image.closest('figure').querySelector('figcaption').textContent = method.text;
      }
      const src = 'images/' + path + '/results/' + file + (sceneKey === 'polar028' ? '' : '?v=alpha1024-1');
      image.src = src;
      image.alt = sceneLabel + ' · ' + description;
      image.closest('a').href = src;
    }
  }

  async function loadSelection(resetTime) {
    if (!active) return;
    const currentLoad = ++loadId;
    const time = resetTime || !ready ? 0 : leftVideo.currentTime;
    const sceneKey = value(scene);
    const path = currentExperiment().prefix + sceneKey;
    updateResults(sceneKey, path);
    const light = value(lighting);
    const methods = [value(leftSelect), value(rightSelect)];
    ready = false;
    pauseBoth();
    play.disabled = true;
    timeline.disabled = true;
    status.textContent = 'Loading comparison…';
    status.hidden = false;
    leftLabel.textContent = label(leftSelect);
    rightLabel.textContent = label(rightSelect);
    const mediaVersion = sceneKey === 'polar028' ? '' : '?v=alpha1024-1';
    const inputPath = `images/${path}/sunset-input.jpg${mediaVersion}`;
    if (inputImage.getAttribute('src') !== inputPath) inputImage.src = inputPath;
    inputImage.alt = `${label(scene)}, representative Sunset input at yaw ${['xyz', 'mixed'].includes(value(experiment)) ? 10 : 2}°`;

    try {
      await Promise.all(videos.map((video, index) => {
        video.poster = `images/${path}/${light}-${methods[index]}.jpg${mediaVersion}`;
        video.src = `videos/${path}/${light}-${methods[index]}.mp4${mediaVersion}`;
        return waitForMetadata(video);
      }));
      if (currentLoad !== loadId) return;
      videos.forEach(video => {
        video.currentTime = Math.min(time, Math.max(0, video.duration - 1 / fps));
      });
      ready = true;
      status.hidden = true;
      play.disabled = false;
      timeline.disabled = false;
      updateTime();
      if (active && wantsPlayback) await startBoth();
    } catch {
      if (currentLoad !== loadId) return;
      status.textContent = 'Could not load this comparison.';
      play.disabled = true;
      timeline.disabled = true;
    }
  }

  divider.addEventListener('input', () => {
    wipe.style.setProperty('--split', `${divider.value}%`);
  });

  play.addEventListener('click', () => {
    wantsPlayback = !wantsPlayback;
    if (wantsPlayback) startBoth();
    else pauseBoth();
  });

  timeline.addEventListener('input', () => {
    if (!ready) return;
    const frame = Number(timeline.value);
    videos.forEach(video => { video.currentTime = frame / fps; });
    readout.value = `${frame * 10}°`;
  });

  for (const group of [scene, lighting, leftSelect, rightSelect]) {
    for (const button of group.querySelectorAll('button[data-value]')) {
      button.addEventListener('click', () => {
        if (button.getAttribute('aria-pressed') === 'true') return;
        selected(group).setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        loadSelection(group === scene || group === lighting);
      });
    }
  }

  function selectExperiment(button, updateHash = false) {
    if (button.getAttribute('aria-pressed') === 'true') return;
    selected(experiment).setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-pressed', 'true');
    configureExperiment();
    if (!active) ready = false;
    if (updateHash) history.replaceState(null, '', button.id ? '#' + button.id : '#stage2-comparison');
    loadSelection(true);
  }

  for (const button of experiment.querySelectorAll('button[data-value]')) {
    button.addEventListener('click', () => selectExperiment(button, true));
  }

  function openExperimentHash() {
    const button = [...experiment.querySelectorAll('button[data-value]')]
      .find(candidate => candidate.id && '#' + candidate.id === location.hash);
    if (button) selectExperiment(button);
  }

  openExperimentHash();
  window.addEventListener('hashchange', openExperimentHash);

  function updateVisibility() {
    const visible = !panel.hidden && !document.getElementById('week-2').hidden;
    if (visible === active) return;
    active = visible;
    if (active) {
      if (!ready) loadSelection(true);
      else startBoth();
    } else {
      pauseBoth();
    }
  }

  const observer = new MutationObserver(updateVisibility);
  observer.observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  observer.observe(document.getElementById('week-2'), { attributes: true, attributeFilter: ['hidden'] });
  updateVisibility();
})();
