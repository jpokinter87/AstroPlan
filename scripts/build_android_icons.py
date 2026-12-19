"""Génère les icônes Android à partir du logo AstroPlan.

Usage : uv run --with pillow python scripts/build_android_icons.py
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
LOGO = ROOT / "src/astroplan/assets/icons/astroplan.png"
RES = ROOT / "mobile/android/app/src/main/res"
BACKGROUND = "#1a1612"  # même teinte que astroplanWindow

# Densités Android : icône 48 dp, calque adaptatif 108 dp.
DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}


def full_bleed(logo: Image.Image, size: int) -> Image.Image:
    """Intérieur du logo (sans la bordure arrondie) étendu à un carré de 108 dp.

    L'arc et l'étoile tiennent dans la zone sûre de 66 dp ; les bords sont prolongés
    (ciel en haut, montagne en bas) pour que tout masque de lanceur reste plein.
    """
    inner = logo.crop((48, 48, 464, 464)).convert("RGB")  # 416 px, coins intérieurs opaques
    pad = round(416 * (108 / 64 - 1) / 2)  # l'intérieur occupe 64 dp sur 108
    padded = Image.new("RGB", (416 + 2 * pad, 416 + 2 * pad))
    padded.paste(inner, (pad, pad))
    # Prolonge les bords par réplication des lignes et colonnes extrêmes.
    w = padded.width
    for x in range(pad):
        padded.paste(padded.crop((pad, 0, pad + 1, w)), (x, 0))
        padded.paste(padded.crop((pad + 415, 0, pad + 416, w)), (w - 1 - x, 0))
    for y in range(pad):
        padded.paste(padded.crop((0, pad, w, pad + 1)), (0, y))
        padded.paste(padded.crop((0, pad + 415, w, pad + 416)), (0, w - 1 - y))
    return padded.resize((size, size), Image.Resampling.LANCZOS)


def round_icon(square: Image.Image, size: int) -> Image.Image:
    # Le cercle visible correspond aux 72 dp centraux du calque de 108 dp.
    margin = square.width * 18 // 108
    crop = square.crop((margin, margin, square.width - margin, square.width - margin))
    big = crop.resize((size * 4, size * 4), Image.Resampling.LANCZOS).convert("RGBA")
    mask = Image.new("L", big.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, big.width - 1, big.height - 1), fill=255)
    big.putalpha(mask)
    return big.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    logo = Image.open(LOGO).convert("RGBA")
    master = full_bleed(logo, 1024)
    for name, factor in DENSITIES.items():
        folder = RES / f"mipmap-{name}"
        icon = round(48 * factor)
        logo.resize((icon, icon), Image.Resampling.LANCZOS).save(folder / "ic_launcher.png")
        round_icon(master, icon).save(folder / "ic_launcher_round.png")
        master.resize((round(108 * factor),) * 2, Image.Resampling.LANCZOS).save(
            folder / "ic_launcher_foreground.png"
        )
    (RES / "values/ic_launcher_background.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
        f'    <color name="ic_launcher_background">{BACKGROUND.upper()}</color>\n'
        "</resources>\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
