# AR-IA
# Descarga de imágenes de fondo desde Unsplash con API gratuita, necesario registro
# Uso: python download_backgrounds.py
# Requiere: UNSPLASH_ACCESS_KEY en el archivo .env de la raíz del proyecto
# Salida: raw/backgrounds/ (aprox. 100 imágenes JPG 640x640)

import time
import requests
from pathlib import Path
from PIL import Image
from io import BytesIO
from tqdm import tqdm

# ── Leer Access Key desde .env ────────────────────────────────────────────────
def load_env_key():
    env_path = Path(__file__).parent.parent / '.env'  
    if not env_path.exists():
        raise FileNotFoundError(
            f"\n  ERROR: No se encontró .env en {env_path.parent}\n"
            f"  Crea el archivo con:\n"
            f"  UNSPLASH_ACCESS_KEY=tu_access_key_aquí\n"
        )
    for line in env_path.read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if line.startswith('UNSPLASH_ACCESS_KEY='):
            key = line.split('=', 1)[1].strip()
            if key:
                return key
    raise ValueError(
        "\n  ERROR: UNSPLASH_ACCESS_KEY no encontrada o vacía en .env\n"
    )

# ── Configuración ─────────────────────────────────────────────────────────────
OUTPUT_DIR   = Path(__file__).parent / 'raw' / 'backgrounds'
IMG_SIZE     = 640
PER_PAGE     = 10     # máximo efectivo en cuentas demo de Unsplash
N_PAGES      = 3      # páginas por término -> 10 × 3 = 30 imágenes por término
ORIENTATION  = 'squarish'

# Términos simples, una o dos palabras funcionan mejor en cuentas demo
# 7 términos × 3 páginas × 10 imgs = 210 intentos -> objetivo aprox. 100 descargas válidas
# Términos en ingles mejores resultados
SEARCH_TERMS = [
    "engine",
    "mechanic",
    "garage",
    "dashboard",
    "workshop",
    "automobile",
    "motor",
]

# ── Descarga desde Unsplash API con paginación ────────────────────────────────
def fetch_unsplash_page(term: str, access_key: str, page: int) -> list:
    """Devuelve URLs de una página de resultados para un término."""
    headers = {"Authorization": f"Client-ID {access_key}"}
    params  = {
        "query"         : term,
        "per_page"      : PER_PAGE,
        "page"          : page,
        "orientation"   : ORIENTATION,
        "content_filter": "high",
    }
    resp = requests.get(
        "https://api.unsplash.com/search/photos",
        params=params, headers=headers, timeout=15
    )
    if resp.status_code == 401:
        raise ValueError("\n  ERROR: Access Key inválida. Revisa el archivo .env\n")
    if resp.status_code == 403:
        raise RuntimeError(
            "\n  ERROR: Límite de la API alcanzado (50 req/hora).\n"
            "  Espera unos minutos y vuelve a ejecutar el script.\n"
            "  Las imágenes descargadas se conservan.\n"
        )
    resp.raise_for_status()

    return [
        photo['urls']['small']
        for photo in resp.json().get('results', [])
        if photo.get('urls', {}).get('small')
    ]

def download_and_resize(url: str, dest_path: Path) -> bool:
    """Descarga una imagen, la convierte a RGB 640×640 y la guarda como JPG."""
    try:
        resp = requests.get(url, timeout=20)
        resp.raise_for_status()
        img = Image.open(BytesIO(resp.content)).convert('RGB')
        img = img.resize((IMG_SIZE, IMG_SIZE), Image.LANCZOS)
        img.save(dest_path, 'JPEG', quality=92)
        return True
    except Exception as e:
        print(f"\n  Aviso: fallo descarga -> {e}")
        return False

# ── Pipeline principal ────────────────────────────────────────────────────────
def main():
    print("\n" + "="*60)
    print("  AR-IA Background Downloader — Unsplash API")
    print("="*60)

    # 1. Cargar API key
    try:
        access_key = load_env_key()
        print(f"\n  Access Key cargada desde .env ✓")
    except (FileNotFoundError, ValueError) as e:
        print(e)
        return

    # 2. Crear carpeta de salida
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    print(f"  Carpeta de salida : {OUTPUT_DIR.resolve()}")

    # 3. Comprobar imágenes ya existentes
    existing = len(list(OUTPUT_DIR.glob('*.jpg')))
    total_idx = existing
    if existing > 0:
        print(f"\n  Ya existen {existing} imágenes en la carpeta.")
        resp = input("  ¿Añadir más imágenes? (S/N): ").strip().lower()
        if resp != 'S':
            print("  Descarga cancelada.")
            return

    # 4. Descargar por término y página
    total_ok  = 0
    api_calls = 0

    for term in SEARCH_TERMS:
        print(f"\n  Término: '{term}'")
        term_ok = 0

        for page in range(1, N_PAGES + 1):
            # Control preventivo, el demo permite 50 req/hora
            api_calls += 1
            if api_calls > 45:
                print("\n  Aviso: cerca del límite de 50 req/hora.")
                print("  Esperando 60 segundos...")
                time.sleep(60)
                api_calls = 0

            try:
                urls = fetch_unsplash_page(term, access_key, page)
            except RuntimeError as e:
                print(e)
                print("  Continuando con el siguiente término...")
                break
            except Exception as e:
                print(f"  Error en búsqueda (página {page}): {e}")
                break

            if not urls:
                print(f"    Página {page}: sin resultados")
                break

            print(f"    Página {page}: {len(urls)} imágenes — descargando...")
            for url in tqdm(urls, desc=f"    p{page}", unit="img", leave=False):
                dest = OUTPUT_DIR / f"bg_{total_idx:04d}.jpg"
                if download_and_resize(url, dest):
                    total_ok  += 1
                    total_idx += 1
                    term_ok   += 1
                time.sleep(0.15)  # respetar el rate limit

        print(f"  → {term_ok} imágenes guardadas")

    # 5. Resumen final
    total_en_carpeta = len(list(OUTPUT_DIR.glob('*.jpg')))
    print("\n" + "="*60)
    print(f"  Descarga completada")
    print(f"  Nuevas imágenes    : {total_ok}")
    print(f"  Total en carpeta   : {total_en_carpeta}")
    print(f"  Ruta               : {OUTPUT_DIR.resolve()}")
    print("="*60)

    if total_en_carpeta < 50:
        print(f"\n  Aviso: solo {total_en_carpeta} imágenes.")
        print("  Si alcanzaste el límite horario, espera y vuelve a ejecutar.")
        print("  Las imágenes ya descargadas se conservan entre ejecuciones.")
    else:
        print(f"\n  Fondos listos para usar en generate_dataset.py")

if __name__ == '__main__':
    main()
