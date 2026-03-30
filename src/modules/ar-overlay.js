// AR-IA
// Módulo de visualización AR
// Objetivo_3: overlay Three.js con info técnica del vehículo
// Fix móvil, coordenadas desde bboxes suavizados del renderer

import * as THREE from 'three'

// Ancho del panel de información en píxeles de pantalla
const PANEL_WIDTH  = 260
const PANEL_HEIGHT = 210

export class AROverlayModule {
  constructor() {
    this.scene    = null
    this.camera   = null
    this.renderer = null
    this.canvas   = document.getElementById('three-canvas')
    this.panels   = new Map()
    this.isActive = false
    this.animFrameId = null
    this.rendererModule = null // referencia al RendererModule para obtener bboxes suavizados
  }

  // Recibe referencia al RendererModule para leer coordenadas suavizadas
  setRenderer(rendererModule) {
    this.rendererModule = rendererModule
  }

  init() {
    this.scene = new THREE.Scene()

    // Cámara ortográfica — coordenadas en píxeles de pantalla
    // Origen (0,0) en esquina superior izquierda, Y hacia abajo
    this.camera = new THREE.OrthographicCamera(
      0, window.innerWidth,
      0, window.innerHeight,
      -1000, 1000
    )
    // Invertir Y para que 0 sea arriba
    this.camera.position.z = 1
    this.camera.up.set(0, -1, 0)
    this.camera.lookAt(new THREE.Vector3(
      window.innerWidth / 2,
      window.innerHeight / 2,
      0
    ))

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true
    })
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setClearColor(0x000000, 0)

    window.addEventListener('resize', () => this.onResize())

    this.isActive = true
    this.animate()
    console.log('AR Overlay Three.js iniciado')
  }

  updateDetections(detections, dbComponents) {
    if (!this.isActive) return

    // Usar bboxes suavizados del renderer si están disponibles
    const smoothed = this.rendererModule
      ? this.rendererModule.getSmoothedScreenBoxes()
      : null

    // Eliminar paneles de detecciones que ya desaparecieron
    const currentLabels = new Set(detections.map(d => d.label))
    for (const [label, panel] of this.panels) {
      if (!currentLabels.has(label)) {
        this.scene.remove(panel.group)
        panel.texture?.dispose()
        panel.material?.dispose()
        panel.geometry?.dispose()
        this.panels.delete(label)
      }
    }

    detections.forEach(detection => {
      // Obtener bbox en coordenadas de pantalla
      const box = smoothed?.get(detection.label)
      if (!box) return

      const { x, y, w, h } = box

      // Buscar datos del componente en la BD
      const componentData = dbComponents.find(c =>
        c.name?.toLowerCase().includes(detection.label.toLowerCase()) ||
        detection.label.toLowerCase().includes(c.name?.toLowerCase() || '')
      )

      if (this.panels.has(detection.label)) {
        this.updatePanelPosition(this.panels.get(detection.label), x, y, w, h)
      } else {
        const panel = this.createInfoPanel(detection, componentData, x, y, w, h)
        this.panels.set(detection.label, panel)
        this.scene.add(panel.group)
      }
    })
  }

  createInfoPanel(detection, componentData, x, y, w, h) {
    const group = new THREE.Group()

    // ── Canvas texture del panel ──────────────────────────────────────────
    const panelCanvas = document.createElement('canvas')
    panelCanvas.width  = PANEL_WIDTH  * 2  // x2 para retina
    panelCanvas.height = PANEL_HEIGHT * 2
    const ctx = panelCanvas.getContext('2d')
    ctx.scale(2, 2)

    this.drawPanel(ctx, PANEL_WIDTH, PANEL_HEIGHT, detection, componentData)

    const texture  = new THREE.CanvasTexture(panelCanvas)
    const geometry = new THREE.PlaneGeometry(PANEL_WIDTH, PANEL_HEIGHT)
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthTest: false
    })
    const mesh = new THREE.Mesh(geometry, material)
    group.add(mesh)

    // ── Línea conectora ───────────────────────────────────────────────────
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 0)
    ])
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x00d4ff,
      transparent: true,
      opacity: 0.6
    })
    const line = new THREE.Line(lineGeo, lineMat)
    group.add(line)

    const panel = { group, mesh, line, texture, geometry, material, panelCanvas, ctx, detection, componentData }
    this.updatePanelPosition(panel, x, y, w, h)

    return panel
  }

  updatePanelPosition(panel, x, y, w, h) {
    if (!panel.mesh) return

    const cx = x + w / 2  // centro horizontal del bbox
    const cy = y           // borde superior del bbox

    // Posición del panel: arriba del bbox con margen
    const margin   = 16
    const panelY   = cy - PANEL_HEIGHT / 2 - margin
    const panelX   = Math.max(
      PANEL_WIDTH / 2 + 8,
      Math.min(cx, window.innerWidth - PANEL_WIDTH / 2 - 8)
    )

    // Mantener panel dentro de la pantalla verticalmente
    const finalY = Math.max(PANEL_HEIGHT / 2 + 8, panelY)

    panel.mesh.position.set(panelX, finalY, 0)

    // Actualizar línea conectora: desde centro-inferior del panel al top-center del bbox
    const lineStart = new THREE.Vector3(panelX, finalY + PANEL_HEIGHT / 2, 0)
    const lineEnd   = new THREE.Vector3(cx, cy, 0)

    const positions = panel.line.geometry.attributes.position
    if (positions) {
      positions.setXYZ(0, lineStart.x, lineStart.y, lineStart.z)
      positions.setXYZ(1, lineEnd.x,   lineEnd.y,   lineEnd.z)
      positions.needsUpdate = true
    }
  }

  drawPanel(ctx, width, height, detection, componentData) {
    ctx.clearRect(0, 0, width, height)

    // Fondo
    ctx.fillStyle = 'rgba(10, 12, 28, 0.92)'
    this._roundRect(ctx, 0, 0, width, height, 10)
    ctx.fill()

    // Borde color confianza
    const borderColor = detection.confidence >= 85 ? '#00ff88' :
                        detection.confidence >= 70 ? '#00d4ff' : '#ffaa00'
    ctx.strokeStyle = borderColor
    ctx.lineWidth   = 2
    this._roundRect(ctx, 1, 1, width - 2, height - 2, 10)
    ctx.stroke()

    // Header — nombre componente
    ctx.fillStyle = borderColor
    ctx.font      = 'bold 14px system-ui, sans-serif'
    const nombre  = componentData ? componentData.name : detection.label
    ctx.fillText(this._truncate(nombre, 30), 12, 24)

    // Confianza
    ctx.fillStyle = 'rgba(255,255,255,0.45)'
    ctx.font      = '11px system-ui, sans-serif'
    ctx.fillText(`Confianza: ${detection.confidence}%`, 12, 42)

    if (componentData) {
      // Separador
      ctx.strokeStyle = 'rgba(255,255,255,0.1)'
      ctx.lineWidth   = 1
      ctx.beginPath()
      ctx.moveTo(12, 52)
      ctx.lineTo(width - 12, 52)
      ctx.stroke()

      // Ubicación
      ctx.fillStyle = 'rgba(255,255,255,0.6)'
      ctx.font      = '10px system-ui, sans-serif'
      ctx.fillText('📍 ' + this._truncate(componentData.location || '', 34), 12, 68)

      // Especificaciones — max 3 entradas
      const specs      = componentData.specifications || {}
      const specKeys   = Object.entries(specs).filter(([k]) => k !== 'notes').slice(0, 3)

      specKeys.forEach(([key, val], i) => {
        const rowY = 90 + i * 30

        // Clave
        ctx.fillStyle = '#00d4ff'
        ctx.font      = 'bold 10px system-ui, sans-serif'
        ctx.fillText(key + ':', 12, rowY)

        // Valor
        ctx.fillStyle = '#e0e0e0'
        ctx.font      = '10px system-ui, sans-serif'
        ctx.fillText(this._truncate(String(val), 26), 12, rowY + 14)
      })

      // Nota de advertencia
      if (specs.notes) {
        ctx.fillStyle = '#fbbf24'
        ctx.font      = 'italic 10px system-ui, sans-serif'
        ctx.fillText('⚠ ' + this._truncate(specs.notes, 36), 12, height - 12)
      }
    } else {
      // Sin datos en BD
      ctx.fillStyle = 'rgba(255,255,255,0.35)'
      ctx.font      = '11px system-ui, sans-serif'
      ctx.fillText('Sin datos en base de datos', 12, 72)
    }
  }

  animate() {
    this.animFrameId = requestAnimationFrame(() => this.animate())
    this.renderer.render(this.scene, this.camera)
  }

  onResize() {
    this.camera.right  = window.innerWidth
    this.camera.bottom = window.innerHeight
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    this.clearAll()
  }

  clearAll() {
    for (const [, panel] of this.panels) {
      this.scene.remove(panel.group)
      panel.texture?.dispose()
      panel.material?.dispose()
      panel.geometry?.dispose()
    }
    this.panels.clear()
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.lineTo(x + w - r, y)
    ctx.quadraticCurveTo(x + w, y, x + w, y + r)
    ctx.lineTo(x + w, y + h - r)
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
    ctx.lineTo(x + r, y + h)
    ctx.quadraticCurveTo(x, y + h, x, y + h - r)
    ctx.lineTo(x, y + r)
    ctx.quadraticCurveTo(x, y, x + r, y)
    ctx.closePath()
  }

  _truncate(str, max) {
    return str.length > max ? str.slice(0, max) + '…' : str
  }
}
