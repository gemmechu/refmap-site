(() => {
  const panel = document.getElementById('baseline-comparison');
  if (!panel) return;

  const lighting = document.getElementById('baseline-lighting');
  const scene = document.getElementById('baseline-scene');
  const inputImage = document.getElementById('baseline-input');
  const groups = ['baseline-left', 'baseline-right'].map(id => document.getElementById(id));
  const videos = ['baseline-left-video', 'baseline-right-video'].map(id => document.getElementById(id));
  const labels = ['baseline-left-label', 'baseline-right-label'].map(id => document.getElementById(id));
  const wipe = document.getElementById('baseline-wipe');
  const divider = document.getElementById('baseline-range');
  const status = document.getElementById('baseline-status');
  const play = document.getElementById('baseline-play');
  const timeline = document.getElementById('baseline-timeline');
  const yaw = document.getElementById('baseline-yaw');
  const fps = 12;
  const frameCount = 36;
  const selected = group => group.querySelector('[aria-pressed="true"]');
  const select = (group, button) => {
    selected(group).setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-pressed', 'true');
  };

  let active = false;
  let ready = false;
  let wantsPlayback = true;
  let animationId = 0;
  let currentLoad;
  const preferred = ['neural-gaffer', 'ours'];

  function pauseBoth() {
    videos.forEach(video => video.pause());
    cancelAnimationFrame(animationId);
    animationId = 0;
    play.textContent = 'Play';
  }

  function updateTime() {
    const frame = Math.min(frameCount - 1, Math.floor(videos[0].currentTime * fps));
    timeline.value = String(frame);
    yaw.value = `${frame * 10}°`;
  }

  function synchronize() {
    if (!active || !ready || !wantsPlayback || videos[0].paused) {
      animationId = 0;
      return;
    }
    if (!videos[1].seeking && Math.abs(videos[0].currentTime - videos[1].currentTime) > 1 / fps) {
      videos[1].currentTime = videos[0].currentTime;
    }
    updateTime();
    animationId = requestAnimationFrame(synchronize);
  }

  async function startBoth() {
    if (!active || !ready || !wantsPlayback) return;
    videos[1].currentTime = videos[0].currentTime;
    const load = currentLoad;
    try {
      await Promise.all(videos.map(video => video.play()));
      if (load !== currentLoad || !active || !wantsPlayback) return;
      play.textContent = 'Pause';
      if (!animationId) animationId = requestAnimationFrame(synchronize);
    } catch {
      if (load !== currentLoad) return;
      wantsPlayback = false;
      pauseBoth();
    }
  }

  function waitForMetadata(video, signal) {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', onReady);
        video.removeEventListener('error', onError);
        signal.removeEventListener('abort', onAbort);
      };
      const onReady = () => { cleanup(); resolve(); };
      const onError = () => { cleanup(); reject(new Error('Video unavailable')); };
      const onAbort = () => { cleanup(); reject(new Error('Selection changed')); };
      video.addEventListener('loadedmetadata', onReady, { once: true });
      video.addEventListener('error', onError, { once: true });
      signal.addEventListener('abort', onAbort, { once: true });
      video.load();
      if (video.readyState >= 1) onReady();
    });
  }

  function assetPath(sceneKey, method, light) {
    const folder = method === 'ours' || method === 'gt' ? `flagship32-${sceneKey}` : `baseline-${sceneKey}`;
    const suffix = method === 'ours' ? '32x64' : method;
    const version = sceneKey === 'polar028' ? '' : '?v=alpha1024-1';
    return { video: `videos/${folder}/${light}-${suffix}.mp4${version}`, poster: `images/${folder}/${light}-${suffix}.jpg${version}` };
  }

  async function configureMethods(sceneKey, light, load) {
    const methods = ['neural-gaffer', 'diffusion-renderer', 'ours', 'gt'];
    const results = await Promise.all(methods.map(async method => {
      if (method === 'ours' || method === 'gt') return true;
      try {
        const response = await fetch(assetPath(sceneKey, method, light).video, { method: 'HEAD', cache: 'no-store', signal: load.signal });
        return response.ok && response.headers.get('content-type')?.startsWith('video/');
      } catch { return false; }
    }));
    if (load !== currentLoad) return;
    const available = methods.filter((_, index) => results[index]);
    groups.forEach((group, side) => {
      for (const button of group.querySelectorAll('button')) {
        button.disabled = !available.includes(button.dataset.value);
        button.title = button.disabled ? 'Results pending' : '';
      }
      const opposite = preferred[1 - side];
      const fallback = opposite === 'ours' ? 'gt' : opposite === 'gt' ? 'ours' : side === 0 ? 'ours' : 'gt';
      const key = available.includes(preferred[side]) ? preferred[side] : fallback;
      select(group, group.querySelector(`[data-value="${key}"]`));
    });
  }

  async function loadSelection(resetTime) {
    if (!active) return;
    const time = resetTime ? 0 : Number(timeline.value) / fps;
    currentLoad?.abort();
    const load = new AbortController();
    currentLoad = load;
    const light = selected(lighting).dataset.value;
    const sceneKey = selected(scene).dataset.value;
    inputImage.src = `images/flagship32-${sceneKey}/sunset-input.jpg${sceneKey === 'polar028' ? '' : '?v=alpha1024-1'}`;
    inputImage.alt = `${selected(scene).dataset.label} under Sunset lighting`;
    ready = false;
    pauseBoth();
    play.disabled = true;
    timeline.disabled = true;
    status.textContent = 'Loading comparison…';
    status.hidden = false;

    try {
      await configureMethods(sceneKey, light, load);
      if (load !== currentLoad) return;
      await Promise.all(videos.map((video, index) => {
        const method = selected(groups[index]);
        const key = method.dataset.value;
        const paths = assetPath(sceneKey, key, light);
        labels[index].textContent = method.textContent;
        video.poster = paths.poster;
        video.src = paths.video;
        return waitForMetadata(video, load.signal);
      }));
      if (load !== currentLoad) return;
      videos.forEach(video => { video.currentTime = Math.min(time, Math.max(0, video.duration - 1 / fps)); });
      ready = true;
      status.hidden = true;
      play.disabled = false;
      timeline.disabled = false;
      updateTime();
      await startBoth();
    } catch {
      if (load !== currentLoad) return;
      status.textContent = 'Could not load this comparison.';
    }
  }

  divider.addEventListener('input', () => wipe.style.setProperty('--split', `${divider.value}%`));
  play.addEventListener('click', () => {
    wantsPlayback = !wantsPlayback;
    if (wantsPlayback) startBoth();
    else pauseBoth();
  });
  timeline.addEventListener('input', () => {
    if (!ready) return;
    const frame = Number(timeline.value);
    videos.forEach(video => { video.currentTime = frame / fps; });
    yaw.value = `${frame * 10}°`;
  });
  for (const group of [scene, lighting, ...groups]) {
    for (const button of group.querySelectorAll('button[data-value]')) {
      button.addEventListener('click', () => {
        if (button === selected(group)) return;
        select(group, button);
        const side = groups.indexOf(group);
        if (side >= 0) preferred[side] = button.dataset.value;
        loadSelection(group === lighting || group === scene);
      });
    }
  }

  function updateVisibility() {
    const visible = !panel.hidden && !document.getElementById('week-2').hidden;
    if (visible === active) return;
    active = visible;
    if (!active) pauseBoth();
    else if (ready) startBoth();
    else loadSelection(true);
  }
  const observer = new MutationObserver(updateVisibility);
  for (const element of [panel, document.getElementById('week-2')]) {
    observer.observe(element, { attributes: true, attributeFilter: ['hidden'] });
  }
  updateVisibility();
})();
