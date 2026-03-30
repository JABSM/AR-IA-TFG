# AR-IA
# Generador de códigos QR imprimibles para cada componente del Peugeot 5008
# Los QR son el sistema de fallback cuando YOLO no supera el umbral de confianza (70%)
# Formato QR: "ARIA:<componentId>"  ej: "ARIA:deposito-frenos"
# Ejecutar desde: C:\Dev\AR-IA-TFG\
# Uso:
#   Generar todos los QR:
#     python generate_qr_codes.py
#   Generar solo un componente:
#     python generate_qr_codes.py --component deposito-frenos
#   Cambiar tamaño de sticker (mm):
#     python generate_qr_codes.py --size 40

import argparse
import sys
from pathlib import Path

try:
    import qrcode
    from qrcode.image.pil import PilImage
except ImportError:
    print("Instala la dependencia: pip install qrcode[pil]")
    sys.exit(1)

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    print("Instala la dependencia: pip install Pillow")
    sys.exit(1)

# ── Configuración ─────────────────────────────────────────────────────────────
QR_PREFIX   = 'ARIA:'          # debe coincidir con QR_PREFIX en qr-fallback.js
OUTPUT_DIR  = Path('public/qr-codes')
DPI         = 300              # resolución de impresión
STICKER_MM  = 35               # tamaño del sticker en mm (ajustable con --size)

# ── Componentes: id → etiqueta impresa en el sticker ─────────────────────────
COMPONENTS = {
    'bateria':               'Batería',
    'filtro-aceite':         'Filtro de Aceite',
    'filtro-aire':           'Filtro de Aire',
    'deposito-refrigerante': 'Depósito Refrigerante',
    'deposito-frenos':       'Depósito Frenos',
    'deposito-limpiaparab':  'Depósito Limpiaparab.',
    'volante':               'Volante',
    'pedal-freno':           'Pedal de Freno',
    'fusibles-habitaculo':   'Fusibles Habitáculo',
    'fusibles-motor':        'Fusibles Motor',
    'faros-delanteros':      'Faros Delanteros',
    'frenos-delanteros':     'Frenos Delanteros',
}

# Colores del sistema AR-IA (coherencia visual con la PWA)
COLOR_NAVY = (0, 33, 71)       # #002147 — fondo del sticker
COLOR_CYAN = (0, 180, 202)     # #00B4CA — borde y texto del sticker
COLOR_WHITE = (255, 255, 255)

def mm_to_px(mm, dpi=DPI):
    """Convierte milímetros a píxeles a la resolución dada."""
    return int(mm * dpi / 25.4)

def generate_qr_sticker(component_id: str, label: str, sticker_mm: int) -> Image.Image:
    """
    Genera un sticker PNG con:
    - Código QR con contenido "ARIA:<component_id>"
    - Texto de la etiqueta del componente
    - Diseño visual coherente con la PWA (navy + cyan)
    """
    sticker_px = mm_to_px(sticker_mm)
    padding    = mm_to_px(2)

    # ── Generar QR ────────────────────────────────────────────────────────────
    qr = qrcode.QRCode(
        version            = 2,    # versión 2 = 25x25 módulos, suficiente para el contenido
        error_correction   = qrcode.constants.ERROR_CORRECT_H,  # 30% corrección de errores
        box_size           = 10,
        border             = 2,
    )
    qr.add_data(f"{QR_PREFIX}{component_id}")
    qr.make(fit=True)

    # QR en blanco y negro puro para máxima legibilidad
    qr_img = qr.make_image(fill_color="black", back_color="white").convert('RGB')

    # ── Calcular layout ───────────────────────────────────────────────────────
    # El sticker tiene: margen | QR | texto | margen
    # Texto ocupa ~15% de la altura total
    text_area_h = mm_to_px(6)
    total_h     = sticker_px
    qr_size     = total_h - text_area_h - padding * 3

    qr_img = qr_img.resize((qr_size, qr_size), Image.LANCZOS)

    # ── Componer sticker ──────────────────────────────────────────────────────
    sticker = Image.new('RGB', (sticker_px, total_h), COLOR_NAVY)
    draw    = ImageDraw.Draw(sticker)

    # Borde cyan
    border_w = max(2, mm_to_px(0.5))
    draw.rectangle(
        [0, 0, sticker_px - 1, total_h - 1],
        outline=COLOR_CYAN, width=border_w
    )

    # QR centrado en la mitad superior
    qr_x = (sticker_px - qr_size) // 2
    qr_y = padding
    sticker.paste(qr_img, (qr_x, qr_y))

    # Texto del componente centrado bajo el QR
    try:
        # Intentar fuente del sistema Windows (coherencia con los documentos UOC)
        font = ImageFont.truetype("calibrib.ttf", size=mm_to_px(3.5))
    except OSError:
        try:
            font = ImageFont.truetype("arial.ttf", size=mm_to_px(3.5))
        except OSError:
            font = ImageFont.load_default()

    text_y = qr_y + qr_size + padding
    draw.text(
        (sticker_px // 2, text_y + text_area_h // 2),
        label,
        fill=COLOR_CYAN,
        font=font,
        anchor='mm'  # centrado horizontal y vertical
    )

    # Pequeño indicador del id del componente (gris tenue, para referencia)
    try:
        font_small = ImageFont.truetype("calibri.ttf", size=mm_to_px(1.8))
    except OSError:
        font_small = ImageFont.load_default()

    draw.text(
        (sticker_px // 2, total_h - mm_to_px(1.5)),
        component_id,
        fill=(100, 100, 120),
        font=font_small,
        anchor='mm'
    )

    return sticker

def generate_print_sheet(stickers: dict, sticker_mm: int) -> Image.Image:
    """
    Compone todos los stickers en una hoja A4 imprimible.
    Calcula automáticamente filas y columnas.
    """
    a4_w_mm, a4_h_mm = 210, 297
    margin_mm  = 10
    gap_mm     = 5

    a4_w_px = mm_to_px(a4_w_mm)
    a4_h_px = mm_to_px(a4_h_mm)
    sticker_px = mm_to_px(sticker_mm)
    gap_px     = mm_to_px(gap_mm)
    margin_px  = mm_to_px(margin_mm)

    # Calcular columnas y filas posibles en A4
    cols = (a4_w_px - 2 * margin_px + gap_px) // (sticker_px + gap_px)
    rows = (a4_h_px - 2 * margin_px + gap_px) // (sticker_px + gap_px)
    max_stickers = cols * rows

    sheet = Image.new('RGB', (a4_w_px, a4_h_px), (240, 240, 240))
    draw  = ImageDraw.Draw(sheet)

    # Título de la hoja
    try:
        font_title = ImageFont.truetype("calibrib.ttf", size=mm_to_px(5))
    except OSError:
        font_title = ImageFont.load_default()

    draw.text(
        (a4_w_px // 2, margin_px // 2),
        "AR-IA · Códigos QR Fallback · Peugeot 5008 Allure 2012",
        fill=(0, 33, 71),
        font=font_title,
        anchor='mm'
    )

    sticker_list = list(stickers.items())
    if len(sticker_list) > max_stickers:
        print(f"  Aviso: la hoja A4 solo cabe {max_stickers} stickers de {sticker_mm}mm")
        sticker_list = sticker_list[:max_stickers]

    for idx, (component_id, sticker_img) in enumerate(sticker_list):
        col = idx % cols
        row = idx // cols
        x = margin_px + col * (sticker_px + gap_px)
        y = margin_px + mm_to_px(8) + row * (sticker_px + gap_px)
        sheet.paste(sticker_img, (x, y))

    return sheet

def parse_args():
    parser = argparse.ArgumentParser(description='AR-IA QR Code Generator')
    parser.add_argument(
        '--component', default=None,
        help='Generar solo un componente (ej: deposito-frenos). Por defecto genera todos.'
    )
    parser.add_argument(
        '--size', type=int, default=STICKER_MM,
        help=f'Tamaño del sticker en mm (default: {STICKER_MM}mm)'
    )
    parser.add_argument(
        '--no-sheet', action='store_true',
        help='No generar hoja A4 compuesta, solo stickers individuales.'
    )
    return parser.parse_args()

def main():
    args = parse_args()

    print("\n" + "="*60)
    print("  AR-IA QR Code Generator - Peugeot 5008 Allure 2012")
    print("="*60)
    print(f"  Formato QR : {QR_PREFIX}<componentId>")
    print(f"  Tamaño     : {args.size}mm × {args.size}mm  ({DPI} DPI)")
    print(f"  Salida     : {OUTPUT_DIR}/")

    # Seleccionar componentes a procesar
    if args.component:
        if args.component not in COMPONENTS:
            print(f"\n  ERROR: Componente desconocido → '{args.component}'")
            print(f"  Disponibles: {', '.join(COMPONENTS.keys())}")
            sys.exit(1)
        targets = {args.component: COMPONENTS[args.component]}
    else:
        targets = COMPONENTS

    # Crear directorio de salida
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    # Generar stickers individuales
    stickers = {}
    print(f"\n  Generando {len(targets)} sticker(s)...\n")

    for component_id, label in targets.items():
        sticker = generate_qr_sticker(component_id, label, args.size)
        filename = OUTPUT_DIR / f"qr_{component_id}.png"
        sticker.save(filename, dpi=(DPI, DPI))
        stickers[component_id] = sticker
        print(f"  ✓  {filename.name}  →  {QR_PREFIX}{component_id}")

    # Generar hoja A4 compuesta
    if not args.no_sheet and len(stickers) > 1:
        print(f"\n  Generando hoja A4 imprimible...")
        sheet = generate_print_sheet(stickers, args.size)
        sheet_path = OUTPUT_DIR / "qr_sheet_A4.png"
        sheet.save(sheet_path, dpi=(DPI, DPI))
        print(f"  ✓  {sheet_path.name}")

    print(f"\n{'='*60}")
    print(f"  COMPLETADO — {len(stickers)} QR generados en {OUTPUT_DIR}/")
    print(f"{'='*60}")
    print(f"\n  Instrucciones de uso:")
    print(f"  1. Imprime 'qr_sheet_A4.png' en papel autoadhesivo (A4)")
    print(f"  2. Recorta y pega cada sticker sobre el componente real")
    print(f"  3. El sistema AR-IA los detectará automáticamente")
    print(f"     cuando YOLO no alcance el umbral de confianza (70%)")

if __name__ == '__main__':
    main()
