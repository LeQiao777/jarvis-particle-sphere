'use strict';

const audio = (() => {
  const stage = document.querySelector('#stage');
  const panel = document.querySelector('#panel');
  const notice = document.querySelector('#notice');
  let context, noticeTimer, cursorTimer, panelTimer, hinted = false;

  function inform(message, duration = 6000) {
    clearTimeout(noticeTimer);
    notice.textContent = message;
    notice.hidden = false;
    noticeTimer = setTimeout(() => { notice.hidden = true; }, duration);
  }

  function errorText(error, system) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
      return system ? '未获共享权限或已取消。按 H 打开设置后可重新捕获系统声音。'
        : '麦克风权限被拒绝。请在地址栏左侧的网站设置中允许使用麦克风，再点击画面重试。';
    }
    if (error.name === 'NotFoundError' && !system) return '未找到麦克风。请连接设备后再点击画面。';
    if (error.name === 'NotReadableError' && !system) return '麦克风暂时无法使用。请检查 Windows 麦克风权限或设备占用情况后重试。';
    return system ? '无法捕获系统声音。请用 Windows 版 Chrome 或 Edge 打开本地页面后重试。'
      : '无法启动麦克风。请通过 start.bat 打开页面，检查设备和麦克风权限后重试。';
  }

  const approach = (a,b,dt,tau) => a + (b-a) * -Math.expm1(-dt/tau);

  // Continuous soft noise suppression and square-root compression.
  function compress(rms, gain, floor, knee) {
    const x = rms * gain;
    return x*x / (x*x + floor*floor) * Math.sqrt(x / (x + knee));
  }

  class Channel {
    constructor(id) {
      this.system = id === 'system';
      const section = document.getElementById(id);
      this.slider = section.querySelector('input');
      this.status = section.querySelector('span');
      this.meter = section.querySelector('meter');
      this.button = section.querySelector('button');
      this.idleLabel = this.button.textContent;
      this.level = this.shape = this.glide = 0;
      this.reference = this.onset = this.pulse = 0;
      this.bass = this.mid = this.high = 0;
      this.samples = new Float32Array(1024);
      this.spectrum = new Float32Array(512);
      const update = () => {
        this.gain = this.slider.valueAsNumber;
        section.querySelector('output').value = this.gain.toFixed(2) + '×';
      };
      this.slider.oninput = update;
      update();
      this.button.onclick = () => this.stream ? this.stop() : this.start();
    }

    stop(label = '未启用') {
      if (this.stream) {
        for (const track of this.stream.getTracks()) track.stop();
      }
      this.source?.disconnect();
      this.analyser?.disconnect();
      this.stream = this.source = this.analyser = null;
      this.meter.value = 0;
      this.status.textContent = label;
      this.button.textContent = this.idleLabel;
      this.button.classList.remove('active');
    }

    async start() {
      if (this.stream || this.busy) return;
      this.busy = this.button.disabled = true;
      this.status.textContent = '等待授权';
      notice.hidden = true;
      try {
        context ??= new AudioContext({latencyHint: 'interactive'});
        // Keep both calls in the original user gesture, especially getDisplayMedia.
        context.resume().catch(() => inform('音频已暂停，请点击画面恢复。'));
        const devices = navigator.mediaDevices;
        this.stream = this.system
          ? await devices.getDisplayMedia({
              video: true, audio: {suppressLocalAudioPlayback: false},
              systemAudio: 'include', selfBrowserSurface: 'exclude'
            })
          : await devices.getUserMedia({
              audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true}
            });
        for (const video of this.stream.getVideoTracks()) video.stop();
        const track = this.stream.getAudioTracks().find(t => t.readyState === 'live');
        if (!track) {
          this.stop('无音轨');
          inform(this.system ? '未收到系统声音。请重新捕获，选择「整个屏幕」并勾选「同时分享系统音频」。'
            : '未检测到麦克风音轨，请检查输入设备后重试。');
          return;
        }
        track.onended = () => {
          if (!this.stream?.getTracks().includes(track)) return;
          this.stop('已断开');
          inform(this.system ? '系统声音共享已结束，按 H 可重新捕获。' : '麦克风已断开，点击画面可重新连接。');
        };
        track.onmute = () => { this.status.textContent = '已静音'; };
        track.onunmute = () => { this.status.textContent = '已连接'; };
        // Leave the analyser output unconnected. Never play either stream back.
        this.source = context.createMediaStreamSource(new MediaStream([track]));
        this.analyser = context.createAnalyser();
        this.analyser.fftSize = this.samples.length;
        this.analyser.smoothingTimeConstant = 0;
        const bin = hz => Math.round(hz * this.samples.length / context.sampleRate);
        this.cuts = [Math.max(1, bin(60)), bin(280), bin(3000), Math.min(bin(10500),this.spectrum.length)];
        this.source.connect(this.analyser);
        this.status.textContent = track.muted ? '已静音' : '已连接';
        this.button.textContent = this.system ? '停止捕获' : '关闭麦克风';
        this.button.classList.add('active');
        if (!hinted && !document.fullscreenElement && !matchMedia('(display-mode: fullscreen)').matches) {
          inform('按 F11 全屏，按 H 调整声音', 2600);
        }
        hinted = true;
      } catch (error) {
        this.stop('未连接');
        inform(errorText(error, this.system));
      } finally {
        this.busy = this.button.disabled = false;
      }
    }

    band(index, floor, knee) {
      // Convert FFT dB to power, accounting for the one-sided Blackman window.
      let power = 0;
      for (let i=this.cuts[index]; i<this.cuts[index+1]; i++) {
        power += 10 ** (this.spectrum[i] / 10);
      }
      return compress(Math.sqrt(power * (2/.3046)),this.gain,floor,knee);
    }

    sample(dt) {
      let target = 0, bass = 0, mid = 0, high = 0;
      if (this.analyser) {
        this.analyser.getFloatTimeDomainData(this.samples);
        this.analyser.getFloatFrequencyData(this.spectrum);
        let power = 0;
        for (const x of this.samples) power += x*x;
        const floor = this.system ? .0013 : .0045;
        target = compress(Math.sqrt(power/this.samples.length),this.gain,floor,.021);
        bass = this.band(0, floor, .024);
        mid = this.band(1, floor*.75, .016);
        high = this.band(2, floor*.35, .007);
      }

      const rate = target > this.level ? .40 : .06;
      this.level += (target-this.level) * (1-(1-rate)**(dt*60));
      // Two smoothers isolate the sustained shape from the syllable accents.
      const body = this.level ** 1.65;
      this.glide = approach(this.glide,body,dt,body > this.glide ? .099 : .046);
      this.shape = approach(this.shape,this.glide,dt,this.glide > this.shape ? .099 : .046);
      const rise = Math.max(0,target-this.reference);
      this.reference = approach(this.reference,target,dt,.095);
      this.onset = approach(this.onset,Math.tanh(2.8*rise),dt,.024);
      this.pulse = approach(this.pulse,this.onset,dt,this.onset > this.pulse ? .035 : .075);
      this.bass = approach(this.bass,bass,dt,.098);
      this.mid = approach(this.mid,mid,dt,.085);
      this.high = approach(this.high,high,dt,.045);
      if (!panel.hidden) this.meter.value = this.analyser ? this.level : 0;
    }
  }

  const mic = new Channel('mic');
  const system = new Channel('system');
  function wakeCursor() {
    clearTimeout(cursorTimer);
    stage.classList.remove('quiet');
    cursorTimer = setTimeout(() => stage.classList.add('quiet'), 1600);
  }
  wakeCursor();
  stage.onpointermove = wakeCursor;
  stage.onclick = () => {
    if (context?.state === 'suspended') context.resume().catch(() => inform('请重新点击画面以启动音频。'));
    mic.start();
  };
  function renewPanelTimer() {
    clearTimeout(panelTimer);
    if (!panel.hidden) panelTimer = setTimeout(() => setPanel(false),5000);
  }
  for (const event of ['pointermove','pointerdown','pointerup','input','wheel','keydown','click']) {
    panel.addEventListener(event, renewPanelTimer, {passive:true});
  }
  function setPanel(open) {
    panel.hidden = !open;
    renewPanelTimer();
    if (open) {
      notice.hidden = true;
      mic.slider.focus({preventScroll: true});
    }
    else wakeCursor();
  }
  document.querySelector('#close').onclick = () => setPanel(false);
  window.addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code === 'KeyH') setPanel(panel.hidden);
    if (e.key === 'Escape') setPanel(false);
    if (e.key === 'F11') {
      hinted = true;
      setPanel(false);
      notice.hidden = true;
    }
  });
  matchMedia('(display-mode: fullscreen)').addEventListener('change', e => {
    if (e.matches) {
      hinted = true;
      setPanel(false);
      notice.hidden = true;
    }
  });
  window.addEventListener('pagehide', () => { mic.stop(); system.stop(); });
  return {mic, system, sample(dt) { mic.sample(dt); system.sample(dt); }};
})();
