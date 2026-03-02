// AR-IA | Módulo de visualización AR
// Objetivo_3: overlay Three.js con info técnica del Peugeot 5008
// World-locked elements anclados a componentes detectados

import * as THREE from 'three'

export class AROverlayModule {
  constructor() {
    this.scene = null
    this.camera = null
    this.renderer = null
    this.canvas = document.getElementById('three-canvas')
    this.panels = new Map()       // paneles activos por label
    this.isActive = false
    this.animFrameId = null
  }

  init() {
    // Escena Three.js
    this.scene = new THREE.Scene()

    // Cámara ortográfica — ideal para overlay 2D sobre vídeo
    this.camera = new THREE.OrthographicCamera(
      0, window.innerWidth,
      window.innerHeight, 0,
      -1000, 1000
    )

    // Renderer transparente sobre el canvas existente
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true
    })
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    this.renderer.setPixelRatio(window.devicePixelRatio)
    this.renderer.setClearColor(0x000000, 0)

    // Ajustar en resize
    window.addEventListener('resize', () => this.onResize())

    this.isActive = true
    this.animate()
    console.log('AR Overlay Three.js iniciado')
  }

  // Actualizar paneles con las detecciones actuales
  updateDetections(detections, dbComponents) {
    if (!this.isActive) return

    // Eliminar paneles de detecciones que ya no están
    const currentLabels = new Set(detections.map(d => d.label))
    for (const [label, panel] of this.panels) {
      if (!currentLabels.has(label)) {
        this.scene.remove(panel.group)
        this.panels.delete(label)
      }
    }

    // Crear o actualizar panel por cada detección
    detections.forEach(detection => {
      const [x, y, w, h] = detection.bbox

      // Buscar datos del componente en la BD
      const componentData = dbComponents.find(c =>
        c.name.toLowerCase().includes(detection.label.toLowerCase()) ||
        detection.label.toLowerCase().includes(c.name.toLowerCase())
      )

      if (this.panels.has(detection.label)) {
        // Actualizar posición del panel existente
        const panel = this.panels.get(detection.label)
        this.updatePanelPosition(panel, x, y, w, h)
      } else {
        // Crear nuevo panel
        const panel = this.createInfoPanel(detection, componentData, x, y, w, h)
        this.panels.set(detection.label, panel)
        this.scene.add(panel.group)
      }
    })
  }

  createInfoPanel(detection, componentData, x, y, w, h) {
    const group = new THREE.Group()

    // --- Línea conectora del bbox al panel ---
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(x + w / 2, window.innerHeight - y, 0),
      new THREE.Vector3(x + w / 2, window.innerHeight - y + 80, 0)
    ])
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x00d4ff,
      transparent: true,
      opacity: 0.7
    })
    const line = new THREE.Line(lineGeo, lineMat)
    group.add(line)

    // --- Panel de información (canvas texture) ---
    const panelCanvas = document.createElement('canvas')
    panelCanvas.width = 320
    panelCanvas.height = componentData ? 200 : 100
    const ctx = panelCanvas.getContext('2d')

    this.drawPanel(ctx, panelCanvas.width, panelCanvas.height, detection, componentData)

    const texture = new THREE.CanvasTexture(panelCanvas)
    const panelGeo = new THREE.PlaneGeometry(panelCanvas.width * 0.5, panelCanvas.height * 0.5)
    const panelMat = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthTest: false
    })
    const mesh = new THREE.Mesh(panelGeo, panelMat)

    // Posición del panel sobre el bbox
    mesh.position.set(
      x + w / 2,
      window.innerHeight - y + 80 + panelCanvas.height * 0.25,
      0
    )
    group.add(mesh)

    this.updatePanelPosition({ group, mesh, line }, x, y, w, h)

    return { group, mesh, line, texture, panelCanvas, ctx, detection, componentData }
  }

  drawPanel(ctx, width, height, detection, componentData) {
    // Fondo con transparencia
    ctx.clearRect(0, 0, width, height)

    // Fondo panel
    ctx.fillStyle = 'rgba(15, 15, 30, 0.88)'
    this.roundRect(ctx, 0, 0, width, height, 10)
    ctx.fill()

    // Borde color según confianza
    const borderColor = detection.confidence >= 85 ? '#00ff88' :
                        detection.confidence >= 70 ? '#00d4ff' : '#ffaa00'
    ctx.strokeStyle = borderColor
    ctx.lineWidth = 2
    this.roundRect(ctx, 0, 0, width, height, 10)
    ctx.stroke()

    // Nombre del componente
    ctx.fillStyle = borderColor
    ctx.font = 'bold 16px Segoe UI'
    ctx.fillText(
      componentData ? componentData.name : detection.label,
      12, 26
    )

    // Confianza
    ctx.fillStyle = '#888'
    ctx.font = '12px Segoe UI'
    ctx.fillText(`Confianza: ${detection.confidence}%`, 12, 46)

    if (componentData) {
      // Separador
      ctx.strokeStyle = '#2a2a4a'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(12, 56)
      ctx.lineTo(width - 12, 56)
      ctx.stroke()

      // Ubicación
      ctx.fillStyle = '#aaa'
      ctx.font = '11px Segoe UI'
      const loc = componentData.location || ''
      ctx.fillText('📍 ' + this.truncate(loc, 38), 12, 74)

      // Especificaciones principales (max 3)
      const specs = componentData.specifications || {}
      const specEntries = Object.entries(specs)
        .filter(([k]) => k !== 'notes')
        .slice(0, 3)

      specEntries.forEach(([key, val], i) => {
        ctx.fillStyle = '#00d4ff'
        ctx.font = '10px Segoe UI'
        ctx.fillText(`${key}:`, 12, 96 + i * 22)
        ctx.fillStyle = '#e0e0e0'
        ctx.fillText(this.truncate(String(val), 28), 100, 96 + i * 22)
      })

      // Nota si existe
      if (specs.notes) {
        ctx.fillStyle = '#fbbf24'
        ctx.font = 'italic 10px Segoe UI'
        ctx.fillText('⚠ ' + this.truncate(specs.notes, 40), 12, height - 14)
      }
    }
  }

  updatePanelPosition(panel, x, y, w, h) {
    if (!panel.mesh) return

    const cx = x + w / 2
    const cy = window.innerHeight - y

    // Actualizar línea conectora
    if (panel.line) {
      const positions = panel.line.geometry.attributes.position
      if (positions) {
        positions.setXYZ(0, cx, cy, 0)
        positions.setXYZ(1, cx, cy + 80, 0)
        positions.needsUpdate = true
      }
    }

    // Actualizar posición del panel
    panel.mesh.position.set(cx, cy + 80 + 50, 0)
  }

  // Loop de animación Three.js
  animate() {
    this.animFrameId = requestAnimationFrame(() => this.animate())
    this.renderer.render(this.scene, this.camera)
  }

  onResize() {
    this.camera.right = window.innerWidth
    this.camera.top = window.innerHeight
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(window.innerWidth, window.innerHeight)
  }

  clearAll() {
    for (const [, panel] of this.panels) {
      this.scene.remove(panel.group)
    }
    this.panels.clear()
  }

  // --- Helpers ---
  roundRect(ctx, x, y, w, h, r) {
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

  truncate(str, max) {
    return str.length > max ? str.slice(0, max) + '…' : str
  }
}