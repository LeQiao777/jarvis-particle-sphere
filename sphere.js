'use strict';

(() => {
  const canvas = document.querySelector('canvas');
  const g = canvas.getContext('2d', {alpha:false});
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const N = 4500, TAU = Math.PI*2, golden = Math.PI*(3-Math.sqrt(5));
  const array = () => new Float32Array(N);
  const x=array(), y=array(), z=array(), seedPhase=array(), looseness=array();
  const px=array(), py=array(), size=array(), depth=array();
  const stars = [], links = [];
  const groups = n => Array.from({length:n}, () => []);
  const dots = groups(24), lines = groups(12);
  let seed = 8107;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  for (let i=0; i<N; i++) {
    const h = 1 - 2*(i+.5)/N, r = Math.sqrt(1-h*h);
    x[i] = r * Math.cos(golden*i);
    y[i] = h;
    z[i] = r * Math.sin(golden*i);
    seedPhase[i] = TAU * random();
    looseness[i] = random()**3;
    if (random()<.072) stars.push(i);
  }
  // Local constellation graph in object space. Projected links also fade with distance.
  for (const i of stars) {
    const candidates = [];
    for (const j of stars) {
      if (j<=i) continue;
      const d = (x[i]-x[j])**2 + (y[i]-y[j])**2 + (z[i]-z[j])**2;
      if (d<.045) candidates.push({j,d});
    }
    candidates.sort((a,b)=>a.d-b.d);
    for (const {j} of candidates.slice(0,2)) links.push([i,j]);
  }

  let dpr, base, shadow, shine;
  function resize() {
    const side = Math.max(1,Math.min(innerWidth,innerHeight));
    dpr = devicePixelRatio;
    const pixels = Math.min(1800,Math.round(side*dpr));
    canvas.width = canvas.height = pixels;
    // Draw in CSS pixels. Particles do not scale or stretch with the sphere.
    const ratio = pixels/side;
    base = Math.min(.275*side, 290 + Math.max(0,side-1080)*.038);
    g.setTransform(ratio,0,0,ratio,pixels*.5,pixels*.463);
    shadow = g.createRadialGradient(0,0,0,0,0,1);
    shadow.addColorStop(0,'rgba(0,0,0,.14)');
    shadow.addColorStop(.36,'rgba(0,0,0,.08)');
    shadow.addColorStop(.76,'rgba(0,0,0,.014)');
    shadow.addColorStop(1,'rgba(0,0,0,0)');
    shine = g.createRadialGradient(-.095,-.115,0,-.08,-.12,.76);
    shine.addColorStop(0,'rgba(255,255,255,.77)');
    shine.addColorStop(.26,'rgba(255,255,255,.5)');
    shine.addColorStop(.64,'rgba(255,255,255,.12)');
    shine.addColorStop(1,'rgba(255,255,255,0)');
  }
  resize();
  window.addEventListener('resize',resize);

  let last=0, next=0, t=0, flow=0;
  const interval=1000/60;
  function draw(stamp) {
    requestAnimationFrame(draw);
    if (stamp < next-.6) return;
    next = (stamp-next > interval*.9 ? stamp : next) + interval;
    const dt = Math.min(.05,Math.max(.001,(stamp-last)/1000));
    last = stamp;
    if (devicePixelRatio!==dpr) resize();
    audio.sample(dt);
    const m = audio.mic, s = audio.system;
    // Blend overlapping speakers continuously, giving the captured output priority.
    const listen = s.shape, local = (1-listen)**2, speak = m.shape*local;
    const syllable = s.pulse - m.pulse*local;
    const grain = Math.min(1,s.high + m.high*local);
    const scatter = .46*listen + .49*s.mid + .13*m.mid*local;
    const bass = s.bass + .22*m.bass*local;
    if (!reduced.matches) {
      t += dt;
      flow += dt*(.54+1.35*scatter+.42*grain);
    }
    const breath = .032*Math.sin(t*1.24)*(1-speak)*(1-listen);
    const scale = 1 + breath - .226*speak + .082*listen + .054*bass + .065*syllable;
    const rx = base*scale, ry = rx*(1+.25*listen);
    const turn = t*.109+.5, tilt = .28+.18*Math.sin(.17*t);
    const ct = Math.cos(turn), st = Math.sin(turn), ca = Math.cos(tilt), sa = Math.sin(tilt);
    for (const group of dots) group.length=0;
    for (let i=0; i<N; i++) {
      const u = x[i]*ct + z[i]*st, v = z[i]*ct - x[i]*st;
      const w = y[i]*ca - v*sa, front = v*ca + y[i]*sa;
      // A spatially coherent, time-varying displacement field carries nearby
      // points together. Independent phases add a thin moving outer layer.
      const phase = seedPhase[i], loose = looseness[i];
      const a = Math.sin(4.7*w - 2.6*front + 2*u + flow);
      const b = Math.sin(5*u + 3*front - flow*.73 + a*.62);
      const c = Math.cos(5.8*front - 3*w + flow*.88 + b*.86);
      const drift = Math.sin(phase + flow*1.38);
      const plume = loose*loose * (.25-.17*w*w) * (.55+.45*drift);
      const shell = 1 + (.013-.009*speak)*a*b + (.038-.022*speak)*loose*drift
        + scatter*(.045*a*c + .16*loose*drift - .119*loose + .042*b + plume);
      const eddy = scatter*(.055+.056*loose);
      const grit = grain*(.004+.013*loose);
      const fx = u*shell + eddy*(a*front - b*w) + grit*Math.sin(phase*3+t*19+4*b);
      const rawY = w*shell + eddy*(b*u - c*front) + grit*Math.cos(phase*4-t*22+3*a);
      // Smoothly contain the pole particles at peak stretch.
      const fy = rawY / (1 + (rawY/1.128)**24)**(1/24);
      px[i] = rx*fx;
      py[i] = ry*fy;
      const near = depth[i] = Math.max(0,Math.min(1,.5+.5*(front*shell + eddy*(c*w-a*u))));
      size[i] = 1.2 + near;
      const alpha = (.155+.84*near+.055*w) * (1-.05*listen) * (1-.21*loose);
      dots[Math.min(23,Math.floor(alpha*24))].push(i);
    }

    g.globalAlpha = 1;
    g.fillStyle = '#fff';
    g.fillRect(-innerWidth,-innerHeight,2*innerWidth,2*innerHeight);
    g.save();
    g.translate(0,base*.32+ry);
    g.scale(rx*(.87+.06*scatter),base*.108*scale);
    g.fillStyle = shadow;
    g.globalAlpha = .88-.12*listen-.15*speak-3*breath;
    g.fillRect(-1,-1,2,2);
    g.restore();

    g.strokeStyle = '#000';
    g.lineWidth = .9;
    g.globalAlpha = .86*speak;
    g.beginPath();
    g.arc(0,0,rx*(1.087+.036*m.pulse),0,TAU);
    g.stroke();

    for (const group of lines) group.length=0;
    for (let n=0; n<links.length; n++) {
      const [i,j] = links[n];
      const dist = ((px[i]-px[j])/rx)**2 + ((py[i]-py[j])/ry)**2;
      const fade = Math.max(0,Math.min(1,(.0625-dist)/.0225));
      const strength = (.1 + .9*Math.min(depth[i],depth[j]))*fade;
      const band = Math.round(strength*11);
      lines[band].push(n);
    }
    g.lineWidth = .82;
    for (let k=1; k<lines.length; k++) {
      g.globalAlpha = k/11 * (.42+.1*speak-.05*listen);
      g.beginPath();
      for (const n of lines[k]) {
        const [i,j] = links[n];
        g.moveTo(px[i],py[i]);
        g.lineTo(px[j],py[j]);
      }
      g.stroke();
    }

    g.fillStyle = '#000';
    for (let k=0; k<dots.length; k++) {
      g.globalAlpha = (k+.5)/dots.length;
      g.beginPath();
      for (const i of dots[k]) {
        g.moveTo(px[i]+size[i],py[i]);
        g.arc(px[i],py[i],size[i],0,TAU);
      }
      g.fill();
    }
    g.save();
    g.scale(rx,ry);
    g.globalAlpha = 1-.21*speak;
    g.fillStyle = shine;
    g.fillRect(-1,-1,2,2);
    g.restore();
  }
  requestAnimationFrame(draw);
})();
