// perfMonitor.js — Módulo de monitorización de rendimiento para AR-IA
// Mide: FPS, latencia de inferencia, consulta a IndexedDB, detección QR,
//       tiempo frame→panel (anclaje), jitter del bounding box
//
// Uso:
//   import { perfMonitor } from './perfMonitor.js';
//   perfMonitor.mount();                                          // crea overlay
//   perfMonitor.record('inference', performance.now() - t0);      // registra muestra
//   perfMonitor.frameTick();                                      // al inicio de cada RAF
//   perfMonitor.recordBboxPosition('pedal-freno', x, y);          // para jitter
//   console.log(perfMonitor.exportSummary());                     // tras sesión
//
// Toggle visibilidad: tecla "P" o URL con ?perf

class PerfMonitor {
  constructor({ bufferSize = 120 } = {}) {
    this.bufferSize = bufferSize;
    this.metrics = {
      fps:            this._buf(),
      inference:      this._buf(),
      db_query:       this._buf(),
      qr_detect:      this._buf(),
      frame_to_panel: this._buf(),
    };
    this.bboxPositions = {}; // por componente → [{x,y,t}]
    this.jitterBuf = this._buf();
    this.lastFrameTime = 0;
    this.visible = false;
    this.containerEl = null;
    this._setupKeybind();
    this._maybeAutoMount();
    this._startAutoFpsTick();
    // Señal de carga visible en consola — para diagnóstico
    console.info(
      '%c[perfMonitor]%c cargado · pulsa P para alternar · URL ?perf auto-monta',
      'color:#00B4CA;font-weight:bold', 'color:inherit'
    );
  }

  _buf() {
    return { samples: [], min: Infinity, max: 0, count: 0 };
  }

  /** Registra una muestra de latencia para una métrica */
  record(metric, ms) {
    const buf = this.metrics[metric];
    if (!buf) return;
    buf.samples.push(ms);
    if (buf.samples.length > this.bufferSize) buf.samples.shift();
    buf.count++;
    if (ms < buf.min) buf.min = ms;
    if (ms > buf.max) buf.max = ms;
  }

  /** Llamar al inicio de cada frame del bucle de detección */
  frameTick() {
    const now = performance.now();
    if (this.lastFrameTime > 0) {
      const dt = now - this.lastFrameTime;
      if (dt > 0) this.record('fps', 1000 / dt);
    }
    this.lastFrameTime = now;
  }

  /** Registra la posición del bounding box para cálculo de jitter */
  recordBboxPosition(componentId, x, y) {
    if (!this.bboxPositions[componentId]) {
      this.bboxPositions[componentId] = [];
    }
    const hist = this.bboxPositions[componentId];
    hist.push({ x, y, t: performance.now() });
    if (hist.length > 30) hist.shift();
    // Calcular jitter como distancia respecto al frame anterior
    if (hist.length >= 2) {
      const prev = hist[hist.length - 2];
      const curr = hist[hist.length - 1];
      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      this.jitterBuf.samples.push(dist);
      if (this.jitterBuf.samples.length > this.bufferSize) {
        this.jitterBuf.samples.shift();
      }
      this.jitterBuf.count++;
      if (dist < this.jitterBuf.min) this.jitterBuf.min = dist;
      if (dist > this.jitterBuf.max) this.jitterBuf.max = dist;
    }
  }

  /** Estadísticas para una métrica */
  getStats(metric) {
    const buf = metric === 'jitter' ? this.jitterBuf : this.metrics[metric];
    if (!buf || buf.samples.length === 0) {
      return { avg: 0, p50: 0, p95: 0, min: 0, max: 0, n: 0 };
    }
    const sorted = [...buf.samples].sort((a, b) => a - b);
    const sum = sorted.reduce((a, b) => a + b, 0);
    return {
      avg: sum / sorted.length,
      p50: sorted[Math.floor(sorted.length * 0.50)],
      p95: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))],
      min: sorted[0],
      max: sorted[sorted.length - 1],
      n: sorted.length,
    };
  }

  /** Resumen para incluir en la memoria tras una sesión */
  exportSummary() {
    const out = {};
    Object.keys(this.metrics).forEach((m) => (out[m] = this.getStats(m)));
    out.jitter = this.getStats('jitter');
    return out;
  }

  /** Monta el overlay en el DOM */
  mount(parent = document.body) {
    if (this.containerEl) return; // ya montado

    const el = document.createElement('div');
    el.className = 'perf-monitor';
    el.innerHTML = `
      <div class="pm-header" title="Tocar para diagnóstico"> PERFORMANCE </div>
      <div class="pm-grid">
        <span>FPS</span>     <b id="pm-fps">—</b>
        <span>Infer</span>   <b id="pm-inference">—</b>
        <span>DB</span>      <b id="pm-db">—</b>
        <span>QR</span>      <b id="pm-qr">—</b>
        <span>F→Panel</span> <b id="pm-ftp">—</b>
        <span>Jitter</span>  <b id="pm-jitter">—</b>
      </div>
      <div class="pm-foot" id="pm-foot">n=0</div>
      <div class="pm-controls">
        <button class="pm-btn" id="pm-copy" title="Copiar JSON al portapapeles">📋 Copy</button>
        <button class="pm-btn" id="pm-download" title="Descargar JSON">⬇ JSON</button>
        <button class="pm-btn pm-btn-reset" id="pm-reset" title="Reiniciar contadores">↻</button>
      </div>
    `;

    if (!document.getElementById('pm-styles')) {
      const style = document.createElement('style');
      style.id = 'pm-styles';
      style.textContent = `
        .perf-monitor {
          position: fixed; bottom: 12px; left: 12px;
          background: rgba(0, 33, 71, 0.94);
          color: #fff;
          font-family: 'Consolas','Courier New',monospace;
          font-size: 11px;
          padding: 8px 12px;
          border-radius: 6px;
          border: 1px solid #00B4CA;
          z-index: 9999;
          line-height: 1.5;
          min-width: 180px;
          user-select: none;
          backdrop-filter: blur(2px);
        }
        .perf-monitor.hidden { display: none; }
        .pm-header {
          color: #00B4CA;
          font-weight: bold;
          font-size: 10px;
          margin-bottom: 4px;
          letter-spacing: 1px;
          cursor: pointer;
          padding: 2px 0;
        }
        .pm-header:active { opacity: 0.6; }
        .pm-grid {
          display: grid;
          grid-template-columns: auto 1fr;
          gap: 2px 12px;
          align-items: baseline;
        }
        .pm-grid span { color: #94a3b8; }
        .pm-grid b {
          color: #00B4CA;
          font-variant-numeric: tabular-nums;
          text-align: right;
        }
        .pm-foot {
          margin-top: 4px;
          padding-top: 4px;
          border-top: 1px solid rgba(255,255,255,0.1);
          color: #64748b;
          font-size: 9px;
        }
        .pm-controls {
          display: flex;
          gap: 4px;
          margin-top: 6px;
          padding-top: 6px;
          border-top: 1px solid rgba(255,255,255,0.1);
        }
        .pm-btn {
          flex: 1;
          background: rgba(0, 180, 202, 0.15);
          color: #00B4CA;
          border: 1px solid #00B4CA;
          border-radius: 4px;
          padding: 5px 8px;
          font-family: inherit;
          font-size: 10px;
          font-weight: bold;
          cursor: pointer;
          user-select: none;
          touch-action: manipulation;
        }
        .pm-btn:active { background: rgba(0, 180, 202, 0.35); }
        .pm-btn-reset { flex: 0 0 32px; }
        .pm-toast {
          position: fixed;
          bottom: 80px;
          left: 50%;
          transform: translateX(-50%);
          background: rgba(0, 180, 202, 0.95);
          color: #002147;
          padding: 8px 16px;
          border-radius: 4px;
          font-family: 'Consolas','Courier New',monospace;
          font-size: 12px;
          font-weight: bold;
          z-index: 10000;
          pointer-events: none;
          animation: pm-fade 1.8s ease-out forwards;
        }
        @keyframes pm-fade {
          0%   { opacity: 0; transform: translate(-50%, 10px); }
          15%  { opacity: 1; transform: translate(-50%, 0); }
          70%  { opacity: 1; }
          100% { opacity: 0; transform: translate(-50%, -10px); }
        }
      `;
      document.head.appendChild(style);
    }

    parent.appendChild(el);
    this.containerEl = el;
    el.classList.toggle('hidden', !this.visible);

    // 
    el.querySelector('#pm-copy').addEventListener('click', () => this._copyToClipboard());
    el.querySelector('#pm-download').addEventListener('click', () => this._downloadJson());
    el.querySelector('#pm-reset').addEventListener('click', () => {
      this.reset();
      this._toast('Reiniciado');
    });

    // Tocar la cabecera -> diagnóstico (útil sin USB DevTools)
    // Desarrollo problemas con conexión
    el.querySelector('.pm-header').addEventListener('click', () => this._showDiagnostic());

    this._startRenderLoop();
  }

  /** Muestra alert con estado interno; relanza tick FPS solo si está parado */
  _showDiagnostic() {
    const m = this.metrics;
    const tickStatus = this._rafActive
      ? 'rAF activo'
      : (this._fpsIntervalId ? 'setInterval activo' : 'NINGUNO');

    const info = [
      'perfMonitor — diagnóstico',
      '─────────────────────',
      `fps.count: ${m.fps.count}`,
      `inference.count: ${m.inference.count}`,
      `db_query.count: ${m.db_query.count}`,
      `qr_detect.count: ${m.qr_detect.count}`,
      `frame_to_panel.count: ${m.frame_to_panel.count}`,
      `jitter.count: ${this.jitterBuf.count}`,
      '',
      `Tick FPS: ${tickStatus}`,
      `rAF disponible: ${typeof requestAnimationFrame === 'function'}`,
      '',
      m.fps.count < 5 ? 'Al cerrar se relanza el tick.' : 'Tick funcionando correctamente.',
    ].join('\n');

    alert(info);

    // Debug...
    if (m.fps.count < 5 && !this._fpsIntervalId) {
      this._rafActive = false;
      this._fpsIntervalId = setInterval(() => this.frameTick(), 33);
      this._toast('FPS tick activado');
    }
  }

  /** Toast efímero (1.8 s) */
  _toast(message) {
    const t = document.createElement('div');
    t.className = 'pm-toast';
    t.textContent = message;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 1800);
  }

  /** Copia el resumen JSON al portapapeles con fallback */
  async _copyToClipboard() {
    const json = JSON.stringify(this.exportSummary(), null, 2);
    try {
      await navigator.clipboard.writeText(json);
      this._toast('JSON copiado · pégalo donde quieras');
    } catch (err) {
      // Fallback
      const ta = document.createElement('textarea');
      ta.value = json;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        this._toast('JSON copiado (fallback)');
      } catch {
        this._toast('No se pudo copiar · usa v JSON');
      }
      ta.remove();
    }
  }

  /** Descarga el resumen como fichero JSON */
  _downloadJson() {
    const summary = {
      timestamp: new Date().toISOString(),
      userAgent: navigator.userAgent,
      session_duration_s: Math.round(performance.now() / 1000),
      metrics: this.exportSummary(),
    };
    const blob = new Blob([JSON.stringify(summary, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `perfMonitor_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    this._toast('JSON descargado');
  }

  _setupKeybind() {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'p' || e.key === 'P') this.toggle();
    });
    if (typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).has('perf')) {
      this.visible = true;
    }
  }

  /** Auto-mide FPS. Usa rAF primario, con fallback a setInterval solo si rAF no produce muestras. Nunca corren juntos */
  _startAutoFpsTick() {
    if (typeof window === 'undefined') return;

    this._rafActive = true;
    this._fpsIntervalId = null;

    const tick = () => {
      if (!this._rafActive) return; // detiene si se ha pasado a setInterval
      this.frameTick();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);

    // Fallback: si tras 1,5 s rAF no ha producido muestras, parar rAF y usar setInterval
    setTimeout(() => {
      if (this.metrics.fps.count < 5) {
        console.warn('[perfMonitor] rAF no produce muestras — cambiando a setInterval');
        this._rafActive = false;
        this._fpsIntervalId = setInterval(() => this.frameTick(), 33);
      }
    }, 1500);
  }

  /** Auto-monta el overlay si la URL incluye ?perf */
  _maybeAutoMount() {
    if (typeof window === 'undefined') return;
    if (!new URLSearchParams(window.location.search).has('perf')) return;

    const doMount = () => {
      if (document.body) {
        this.mount();
      } else {
        // body aún no existe — reintenta en el próximo tick
        setTimeout(doMount, 50);
      }
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', doMount);
    } else {
      doMount();
    }
  }

  toggle() {
    this.visible = !this.visible;
    if (this.containerEl) {
      this.containerEl.classList.toggle('hidden', !this.visible);
    }
  }

  _startRenderLoop() {
    const fmt = (s, unit, decimals = 1) => {
      if (s.n === 0) return '—';
      const val = unit === 'fps' ? Math.round(s.avg) : s.avg.toFixed(decimals);
      const p95 = unit === 'fps' ? Math.round(s.p95) : s.p95.toFixed(decimals);
      return `${val} <small style="opacity:0.5">p95:${p95}</small> ${unit}`;
    };

    setInterval(() => {
      if (!this.visible || !this.containerEl) return;
      const $ = (id) => this.containerEl.querySelector(id);
      $('#pm-fps').innerHTML       = fmt(this.getStats('fps'), 'fps', 0);
      $('#pm-inference').innerHTML = fmt(this.getStats('inference'), 'ms');
      $('#pm-db').innerHTML        = fmt(this.getStats('db_query'), 'ms', 2);
      $('#pm-qr').innerHTML        = fmt(this.getStats('qr_detect'), 'ms');
      $('#pm-ftp').innerHTML       = fmt(this.getStats('frame_to_panel'), 'ms');
      $('#pm-jitter').innerHTML    = fmt(this.getStats('jitter'), 'px');
      $('#pm-foot').textContent    = `n=${this.metrics.fps.count} · sesión`;
    }, 250);
  }

  /** Reinicia todos los buffers útil entre sesiones de medición */
  reset() {
    Object.keys(this.metrics).forEach((m) => (this.metrics[m] = this._buf()));
    this.jitterBuf = this._buf();
    this.bboxPositions = {};
    this.lastFrameTime = 0;
  }
}

export const perfMonitor = new PerfMonitor();

// Diagnóstico desde consola sin necesidad de USB DevTools
if (typeof window !== 'undefined') {
  window.perfMonitor = perfMonitor;
}
