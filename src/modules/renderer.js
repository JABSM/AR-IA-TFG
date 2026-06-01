// AR-IA
// Módulo de renderizado de detecciones
// Fix, bbox ajustado al objeto más un debounce temporal anti-parpadeo

export class RendererModule {
  constructor() {
    this.canvas    = document.getElementById('ar-canvas')
    this.ctx       = this.canvas.getContext('2d')
    this.isActive  = false
    this.videoEl   = null

    // Suavizado exponencial de posición. 0-1: más bajo  más suave
    this.SMOOTH     = 0.30
    // Factor de ajuste del bbox 0.82 más pequeño y centrado
    this.BBOX_SCALE = 0.82

    // Debounce x frames necesarios para aparecer / desaparecer
    this.FRAMES_TO_SHOW = 4   // debe detectarse 4 frames seguidos para mostrarse
    this.FRAMES_TO_HIDE = 8   // debe perderse 8 frames seguidos para ocultarse

    this.smoothedBoxes  = new Map() // label -> bbox suavizado coords pantalla
    this.frameCounters  = new Map() // label -> { show: n, hide: n }
    this.visibleLabels  = new Set() // labels visibles
  }

  init(videoElement) {
    this.videoEl = videoElement

    const resize = () => {
      this.canvas.width  = window.innerWidth
      this.canvas.height = window.innerHeight
    }

    resize()
    videoElement.addEventListener('loadedmetadata', resize)
    window.addEventListener('resize', resize)

    this.isActive = true
    console.log('Renderer iniciado')
  }

  _getScale() {
    if (!this.videoEl) return { sx: 1, sy: 1, offX: 0, offY: 0 }

    const vW = this.videoEl.videoWidth  || window.innerWidth
    const vH = this.videoEl.videoHeight || window.innerHeight
    const sW = window.innerWidth
    const sH = window.innerHeight

    const videoAspect  = vW / vH
    const screenAspect = sW / sH

    let sx, sy, offX = 0, offY = 0

    if (videoAspect > screenAspect) {
      sy   = sH / vH
      sx   = sy
      offX = (sW - vW * sx) / 2
    } else {
      sx   = sW / vW
      sy   = sx
      offY = (sH - vH * sy) / 2
    }

    return { sx, sy, offX, offY }
  }

  render(rawDetections) {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)

    const { sx, sy, offX, offY } = this._getScale()
    const incomingLabels = new Set(rawDetections.map(d => d.label))

    // ── Actualizar contadores de debounce ───────────────────────────────
    // Decrementar contador show para labels que ya no se detectan
    for (const [label, counters] of this.frameCounters) {
      if (!incomingLabels.has(label)) {
        counters.show = 0
        counters.hide++
        if (counters.hide >= this.FRAMES_TO_HIDE) {
          this.visibleLabels.delete(label)
          this.smoothedBoxes.delete(label)
          this.frameCounters.delete(label)
        }
      }
    }

    // Procesar detecciones entrantes
    for (const detection of rawDetections) {
      const label = detection.label

      if (!this.frameCounters.has(label)) {
        this.frameCounters.set(label, { show: 0, hide: 0 })
      }

      const counters = this.frameCounters.get(label)
      counters.hide = 0
      counters.show = Math.min(counters.show + 1, this.FRAMES_TO_SHOW + 1)

      if (counters.show >= this.FRAMES_TO_SHOW) {
        this.visibleLabels.add(label)
      }

      if (!this.visibleLabels.has(label)) continue

      // Coordenadas brutas en espacio de vídeo > pantalla
      const [rx, ry, rw, rh] = detection.bbox
      let tx = rx * sx + offX
      let ty = ry * sy + offY
      let tw = rw * sx
      let th = rh * sy

      // Reducir bbox centrado en el objeto
      const shrinkX = tw * (1 - this.BBOX_SCALE) / 2
      const shrinkY = th * (1 - this.BBOX_SCALE) / 2
      tx += shrinkX
      ty += shrinkY
      tw -= shrinkX * 2
      th -= shrinkY * 2

      // Suavizado exponencial
      let smooth = this.smoothedBoxes.get(label)
      if (!smooth) {
        smooth = { x: tx, y: ty, w: tw, h: th }
      } else {
        smooth.x += (tx - smooth.x) * this.SMOOTH
        smooth.y += (ty - smooth.y) * this.SMOOTH
        smooth.w += (tw - smooth.w) * this.SMOOTH
        smooth.h += (th - smooth.h) * this.SMOOTH
      }
      this.smoothedBoxes.set(label, smooth)
    }

    // ── Dibujar solo labels visibles ────────────────────────────────────
    for (const label of this.visibleLabels) {
      const smooth = this.smoothedBoxes.get(label)
      if (!smooth) continue

      const detection = rawDetections.find(d => d.label === label)
      const confidence = detection?.confidence ?? 0
      const color = this.getConfidenceColor(confidence)

      const { x, y, w, h } = smooth
      const cornerLen = Math.min(w, h) * 0.20

      this.ctx.strokeStyle = color
      this.ctx.lineWidth   = 2.5
      this.ctx.lineCap     = 'round'

      // Esquinas estilo AR
      ;[
        [[x + cornerLen, y], [x, y], [x, y + cornerLen]],
        [[x + w - cornerLen, y], [x + w, y], [x + w, y + cornerLen]],
        [[x, y + h - cornerLen], [x, y + h], [x + cornerLen, y + h]],
        [[x + w - cornerLen, y + h], [x + w, y + h], [x + w, y + h - cornerLen]]
      ].forEach(([p1, p2, p3]) => {
        this.ctx.beginPath()
        this.ctx.moveTo(...p1)
        this.ctx.lineTo(...p2)
        this.ctx.lineTo(...p3)
        this.ctx.stroke()
      })

      // Etiqueta compacta
      const labelText = `${label}  ${confidence}%`
      this.ctx.font = 'bold 12px system-ui, sans-serif'
      const textW = this.ctx.measureText(labelText).width

      this.ctx.fillStyle = color + 'dd'
      this.ctx.beginPath()
      this.ctx.roundRect(x, y - 24, textW + 14, 22, 4)
      this.ctx.fill()

      this.ctx.fillStyle = '#000'
      this.ctx.fillText(labelText, x + 7, y - 7)
    }
  }

  // Bboxes en coords de pantalla usados por main y ar-overlay
  getSmoothedScreenBoxes() {
    return this.smoothedBoxes
  }

  // Labels actualmente visibles
  getVisibleLabels() {
    return this.visibleLabels
  }

  getConfidenceColor(confidence) {
    if (confidence >= 85) return '#00ff88'
    if (confidence >= 70) return '#00d4ff'
    return '#ffaa00'
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    this.smoothedBoxes.clear()
    this.frameCounters.clear()
    this.visibleLabels.clear()
  }

  // ── Marcadores QR: círculo pulsante + esquinas + hint ──────────────────────
  renderQRMarkers(detections) {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    if (!detections || detections.length === 0) return

    const { sx, sy, offX, offY } = this._getScale()
    const pulse = 0.55 + 0.45 * Math.abs(Math.sin(Date.now() / 600 * Math.PI))

    detections.forEach(det => {
      const [rx, ry, rw, rh] = det.bbox
      const x  = rx * sx + offX
      const y  = ry * sy + offY
      const w  = rw * sx
      const h  = rh * sy
      const cx = x + w / 2
      const cy = y + h / 2
      const r  = Math.min(w, h) * 0.38

      // Círculo
      this.ctx.save()
      this.ctx.globalAlpha = pulse * 0.9
      this.ctx.strokeStyle = '#00d4ff'
      this.ctx.lineWidth   = 2.5
      this.ctx.beginPath()
      this.ctx.arc(cx, cy, r, 0, Math.PI * 2)
      this.ctx.stroke()
      this.ctx.globalAlpha = pulse * 0.12
      this.ctx.fillStyle   = '#00d4ff'
      this.ctx.fill()
      this.ctx.restore()

      // Esquinas AR
      const cl = Math.min(w, h) * 0.18
      this.ctx.strokeStyle = '#00d4ff'
      this.ctx.lineWidth   = 2
      this.ctx.globalAlpha = 0.85
      ;[
        [[x+cl, y],   [x,   y],   [x,   y+cl]],
        [[x+w-cl, y], [x+w, y],   [x+w, y+cl]],
        [[x, y+h-cl], [x,   y+h], [x+cl, y+h]],
        [[x+w-cl,y+h],[x+w, y+h], [x+w, y+h-cl]],
      ].forEach(([p1, p2, p3]) => {
        this.ctx.beginPath()
        this.ctx.moveTo(...p1); this.ctx.lineTo(...p2); this.ctx.lineTo(...p3)
        this.ctx.stroke()
      })
      this.ctx.globalAlpha = 1

      // Label "Toca para leer QR"
      const hint = 'Toca para leer QR'
      this.ctx.font = 'bold 11px system-ui, sans-serif'
      const tw   = this.ctx.measureText(hint).width
      const hx   = cx - tw / 2 - 6
      const hy   = y - 10
      this.ctx.fillStyle = 'rgba(0,212,255,0.85)'
      this.ctx.beginPath()
      this.ctx.roundRect(hx, hy - 16, tw + 12, 20, 4)
      this.ctx.fill()
      this.ctx.fillStyle = '#000'
      this.ctx.fillText(hint, hx + 6, hy - 1)
    })
  }

}
