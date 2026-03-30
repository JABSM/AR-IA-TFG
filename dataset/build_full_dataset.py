# AR-IA | Construccion del dataset completo
# Procesa todos los escaneos del Peugeot 5008 y genera dataset listo para YOLO
# Ejecutar desde: C:\Dev\AR-IA-TFG\dataset\

import sys
from pathlib import Path
from generate_dataset import generate_dataset, generate_yaml

# ── Mapa componentes: nombre -> class_id ──────────────────────────────────────
COMPONENTS = {
    'bateria':               0,
    'filtro_aceite':         1,
    'filtro_aire':           2,
    'deposito_refrigerante': 3,
    'deposito_frenos':       4,
    'deposito_limpiaparab':  5,
    'volante':               6,
    'pedal_freno':           7,
    'fusibles_habitaculo':   8,
    'fusibles_motor':        9,
    'faros_delanteros':      10,
    'frenos_delanteros':     11,
}

CLASS_NAMES = list(COMPONENTS.keys())
SCANS_DIR   = Path('raw')
OUTPUT_DIR  = Path('..') / 'dataset'  # C:\Dev\AR-IA-TFG\dataset\

def main():
    print("\n" + "="*60)
    print("  AR-IA Dataset Builder - Peugeot 5008 Allure 2012")
    print("  36 angulos x 3 elevaciones x 5 fondos x 8 aug")
    print("  ~4.320 imagenes por componente | ~51.840 total")
    print("="*60)

    total_generated  = 0
    components_ok    = []
    components_skip  = []

    for component_name, class_id in COMPONENTS.items():
        ply_path = SCANS_DIR / component_name / f"{component_name}.ply"

        if not ply_path.exists():
            components_skip.append(component_name)
            print(f"\n  Omitido (sin escaneo): {component_name}")
            print(f"  Esperado en: {ply_path}")
            continue

        n_imgs = generate_dataset(
            ply_path       = str(ply_path),
            component_name = component_name,
            class_id       = class_id,
            output_dir     = str(OUTPUT_DIR),
        )
        total_generated += n_imgs
        components_ok.append(component_name)

    # Generar dataset.yaml con los componentes procesados
    if components_ok:
        processed_classes = [c for c in CLASS_NAMES if c in components_ok]
        processed_ids     = {c: COMPONENTS[c] for c in components_ok}

        # Reindexar class_ids si hay componentes pendientes
        yaml_classes = processed_classes
        generate_yaml(str(OUTPUT_DIR), yaml_classes)

    print(f"\n{'='*60}")
    print(f"  RESUMEN FINAL")
    print(f"{'='*60}")
    print(f"  Procesados : {len(components_ok):2d} componentes")
    print(f"  Omitidos   : {len(components_skip):2d} componentes")
    print(f"  Total imgs : {total_generated:,}")

    if components_skip:
        print(f"\n  Pendientes de escanear:")
        for c in components_skip:
            print(f"    - {c}  ->  raw/{c}/{c}.ply")

    if total_generated > 0:
        print(f"\n  Para entrenar:")
        print(f"    yolo train data={OUTPUT_DIR}/dataset.yaml model=yolov8n.pt epochs=100 imgsz=640")

if __name__ == '__main__':
    main()