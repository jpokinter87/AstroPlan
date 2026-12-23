"""Génère la version PDF du manuel d'utilisation à partir de docs/manuel-utilisation.md.

Usage (depuis la racine du dépôt) :
    uv run --with fpdf2 python scripts/manuel_pdf.py

fpdf2 n'est pas une dépendance d'AstroPlan : `--with fpdf2` le fournit le temps de la commande.
Le Markdown pris en charge est celui du manuel : titres `##`/`###`/`####`, paragraphes, listes
(à puces ou numérotées, imbriquées), tableaux, blocs de code, citations `>`, gras, liens et
images seules sur leur ligne `![légende](chemin)` (captures : scripts/captures_manuel.py).
"""

from __future__ import annotations

import argparse
import re
import tomllib
from pathlib import Path
from typing import Any

from fpdf import FPDF
from PIL import Image  # dépendance de fpdf2

ROOT = Path(__file__).resolve().parent.parent
BUNDLED_FONTS = ROOT / "src" / "astroplan" / "assets" / "fonts"
SYSTEM_MONO = Path("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf")
TEXT_W = 170.0  # A4 portrait moins les marges
FIGURE_MAX_H = 115.0  # hauteur maximale d'une capture (mm)


def inline(text: str, keep_bold: bool = True) -> str:
    """Liens -> texte (URL externe entre parenthèses), code et italique -> texte brut."""

    def link(m: re.Match[str]) -> str:
        label, url = m.group(1), m.group(2)
        if url.startswith("http") and url.rstrip("/").split("//")[-1] not in label:
            return f"{label} ({url})"
        return label

    text = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", link, text)
    # « ⌖ » absent de DejaVu Sans Bold ; « -- » serait lu comme un soulignement par fpdf2.
    text = text.replace("`", "").replace("⌖ ", "").replace("\\|", "|").replace("--", "\\--")
    if not keep_bold:
        return text.replace("**", "").replace("*", "")
    return re.sub(r"(?<!\*)\*(?!\*)", "", text)


class ManualPDF(FPDF):
    def __init__(self, version: str, title: str = "Manuel d'utilisation") -> None:
        super().__init__(format="A4")
        self.version = version
        self.title_text = title
        self._in_table = False
        self.alias_nb_pages()
        self.set_margins(20, 15, 20)
        self.set_auto_page_break(auto=True, margin=20)
        self.add_font("DejaVu", "", str(BUNDLED_FONTS / "DejaVuSans.ttf"))
        self.add_font("DejaVu", "B", str(BUNDLED_FONTS / "DejaVuSans-Bold.ttf"))
        mono = SYSTEM_MONO if SYSTEM_MONO.is_file() else BUNDLED_FONTS / "DejaVuSans.ttf"
        self.add_font("Mono", "", str(mono))

    # En-tête et pied de page (pas sur la page de titre)
    def header(self) -> None:
        if self.page_no() > 1:
            self.set_font("DejaVu", "", 7)
            self.set_text_color(120, 120, 120)
            self.cell(0, 5, f"AstroPlan v{self.version} — {self.title_text}", align="C")
            self.ln(8)

    def footer(self) -> None:
        self.set_y(-15)
        self.set_font("DejaVu", "", 7)
        self.set_text_color(120, 120, 120)
        self.cell(0, 10, f"Page {self.page_no()}/{{nb}}", align="C")

    def title_page(self) -> None:
        self.add_page()
        self.ln(60)
        self.set_text_color(30, 30, 30)
        self.set_font("DejaVu", "B", 28)
        self.cell(0, 14, "AstroPlan", align="C", new_x="LMARGIN", new_y="NEXT")
        self.ln(4)
        self.set_font("DejaVu", "B", 18)
        self.set_text_color(70, 70, 70)
        self.cell(0, 12, self.title_text, align="C", new_x="LMARGIN", new_y="NEXT")
        self.ln(20)
        self.set_font("DejaVu", "", 11)
        self.set_text_color(90, 90, 90)
        for line in (f"Version {self.version}", "github.com/jpokinter87/AstroPlan"):
            self.cell(0, 8, line, align="C", new_x="LMARGIN", new_y="NEXT")

    def h1(self, text: str) -> None:
        self.ln(6)
        self.set_font("DejaVu", "B", 16)
        self.set_text_color(25, 25, 25)
        self.cell(0, 10, text, new_x="LMARGIN", new_y="NEXT")
        self.set_draw_color(60, 60, 60)
        self.set_line_width(0.6)
        self.line(self.l_margin, self.get_y(), self.w - self.r_margin, self.get_y())
        self.set_line_width(0.2)
        self.ln(4)

    def h2(self, text: str) -> None:
        self.ln(4)
        self.set_font("DejaVu", "B", 12)
        self.set_text_color(50, 50, 50)
        self.cell(0, 8, text, new_x="LMARGIN", new_y="NEXT")
        self.ln(1)

    def h3(self, text: str) -> None:
        self.ln(2)
        self.set_font("DejaVu", "B", 10)
        self.set_text_color(50, 50, 50)
        self.cell(0, 6, text, new_x="LMARGIN", new_y="NEXT")
        self.ln(1)

    def body(self, text: str) -> None:
        self.set_font("DejaVu", "", 9.5)
        self.set_text_color(30, 30, 30)
        self.multi_cell(0, 5.2, text, markdown=True)
        self.ln(1.5)

    def bullet(self, text: str, marker: str, indent: float) -> None:
        self.set_font("DejaVu", "", 9.5)
        self.set_text_color(30, 30, 30)
        self.set_x(self.l_margin + indent)
        self.cell(6, 5.2, marker)
        self.multi_cell(TEXT_W - indent - 6, 5.2, text, markdown=True)
        self.ln(0.8)

    def note(self, text: str) -> None:
        self.ln(2)
        self.set_fill_color(230, 243, 255)
        self.set_draw_color(100, 150, 220)
        self.set_x(self.l_margin + 5)
        self.set_font("DejaVu", "", 9)
        self.set_text_color(30, 30, 30)
        self.multi_cell(TEXT_W - 10, 5.5, f"  {text}", border=1, fill=True)
        self.ln(2)

    def code(self, lines: list[str]) -> None:
        self.ln(1)
        self.set_font("Mono", "", 8.5)
        self.set_fill_color(242, 242, 242)
        self.set_draw_color(200, 200, 200)
        self.set_text_color(20, 20, 20)
        self.set_x(self.l_margin + 4)
        self.multi_cell(TEXT_W - 8, 5, "\n".join(f" {ln}" for ln in lines), border=1, fill=True)
        self.ln(2)

    def figure(self, path: Path, caption: str) -> None:
        """Capture centrée, à la largeur du texte (réduite si trop haute), légende dessous."""
        with Image.open(path) as img:
            px_w, px_h = img.size
        w = TEXT_W
        h = w * px_h / px_w
        if h > FIGURE_MAX_H:
            w, h = w * FIGURE_MAX_H / h, FIGURE_MAX_H
        if self.get_y() + h + 12 > self.h - 20:
            self.add_page()
        self.ln(2)
        x = self.l_margin + (TEXT_W - w) / 2
        self.image(str(path), x=x, y=self.get_y(), w=w, h=h)
        self.set_draw_color(180, 180, 180)
        self.rect(x, self.get_y(), w, h)
        self.set_y(self.get_y() + h + 1.5)
        self.set_font("DejaVu", "", 8)
        self.set_text_color(110, 110, 110)
        self.multi_cell(0, 4.2, caption, align="C")
        self.ln(3)

    # Les cellules de tableau sont alignées à gauche (fpdf2 justifie par défaut).
    def multi_cell(self, *args: Any, **kwargs: Any) -> Any:
        if self._in_table:
            kwargs.setdefault("align", "L")
        return super().multi_cell(*args, **kwargs)

    def _cell_height(self, width: float, text: str) -> float:
        lines = self.multi_cell(width, 5, f" {text}", dry_run=True, output="LINES")
        return max(len(lines) * 5, 7)

    def table_rows(self, headers: list[str], rows: list[list[str]], widths: list[float]) -> None:
        self._in_table = True
        try:
            self.ln(3)
            self.set_font("DejaVu", "B", 8)
            self.set_fill_color(60, 60, 60)
            self.set_draw_color(60, 60, 60)
            self.set_text_color(255, 255, 255)
            for w, h in zip(widths, headers, strict=True):
                self.cell(w, 7, f" {h}", border=1, fill=True)
            self.ln()
            self.set_font("DejaVu", "", 8)
            self.set_text_color(30, 30, 30)
            for idx, row in enumerate(rows):
                row_h = max(self._cell_height(w, t) for w, t in zip(widths, row, strict=True))
                if self.get_y() + row_h > self.h - 20:
                    self.add_page()
                self.set_fill_color(*((248, 248, 248) if idx % 2 else (255, 255, 255)))
                x0, y0 = self.get_x(), self.get_y()
                for k, (w, t) in enumerate(zip(widths, row, strict=True)):
                    x = x0 + sum(widths[:k])
                    self.rect(x, y0, w, row_h, style="DF")
                    self.set_xy(x, y0)
                    self.multi_cell(w, 5, f" {t}")
                self.set_xy(x0, y0 + row_h)
            self.ln(4)
        finally:
            self._in_table = False


def col_widths(headers: list[str], rows: list[list[str]]) -> list[float]:
    """Première colonne de 36 à 48 mm selon son contenu ; le reste se partage au prorata."""
    longest = [max(len(r[i]) for r in [headers, *rows]) for i in range(len(headers))]
    first = min(48.0, max(36.0, longest[0] * 1.6))
    weights = [min(max(n, 8), 90) for n in longest[1:]]
    return [first, *((TEXT_W - first) * w / sum(weights) for w in weights)]


def split_row(line: str) -> list[str]:
    cells = re.split(r"(?<!\\)\|", line.strip().strip("|"))
    return [inline(c.strip(), keep_bold=False) for c in cells]


def render(markdown: str, pdf: ManualPDF, base_dir: Path) -> None:
    lines = markdown.splitlines()
    pdf.title_page()
    pdf.add_page()
    paragraph: list[str] = []

    def flush() -> None:
        if paragraph:
            pdf.body(inline(" ".join(paragraph)))
            paragraph.clear()

    first_section = True
    i = 1  # la ligne 0 est le titre « # », repris par la page de titre
    while i < len(lines):
        line = lines[i].rstrip()
        stripped = line.strip()
        if not stripped or stripped == "---":
            flush()
            i += 1
        elif stripped.startswith("```"):
            flush()
            block: list[str] = []
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("```"):
                block.append(lines[i])
                i += 1
            pdf.code(block)
            i += 1
        elif stripped.startswith("## "):
            flush()
            # Une section qui commence en bas de page passe à la page suivante.
            if not first_section and pdf.get_y() > 200:
                pdf.add_page()
            first_section = False
            pdf.h1(inline(stripped[3:], keep_bold=False))
            i += 1
        elif m := re.fullmatch(r"!\[([^\]]*)\]\(([^)]+)\)", stripped):
            flush()
            pdf.figure(base_dir / m.group(2), inline(m.group(1), keep_bold=False))
            i += 1
        elif stripped.startswith("### "):
            flush()
            pdf.h2(inline(stripped[4:], keep_bold=False))
            i += 1
        elif stripped.startswith("#### "):
            flush()
            pdf.h3(inline(stripped[5:], keep_bold=False))
            i += 1
        elif stripped.startswith(">"):
            flush()
            quote: list[str] = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                quote.append(lines[i].strip().lstrip(">").strip())
                i += 1
            text = inline(" ".join(quote), keep_bold=False)
            if "version PDF" not in text:  # renvoi vers le PDF : sans objet dans le PDF
                pdf.note(text)
        elif stripped.startswith("|"):
            flush()
            headers = split_row(stripped)
            rows: list[list[str]] = []
            i += 2  # saute la ligne de séparation |---|
            while i < len(lines) and lines[i].strip().startswith("|"):
                rows.append(split_row(lines[i]))
                i += 1
            pdf.table_rows(headers, rows, col_widths(headers, rows))
        elif m := re.match(r"^(\s*)(-|\d+\.)\s+(.*)$", line):
            flush()
            item = [m.group(3)]
            i += 1
            while (
                i < len(lines)
                and lines[i].startswith("  ")
                and not re.match(r"^\s*(-|\d+\.)\s+", lines[i])
            ):
                item.append(lines[i].strip())
                i += 1
            marker = "•" if m.group(2) == "-" else m.group(2)
            pdf.bullet(inline(" ".join(item)), marker=marker, indent=6 + len(m.group(1)) * 2)
        else:
            paragraph.append(stripped)
            i += 1
    flush()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--src", type=Path, default=ROOT / "docs" / "manuel-utilisation.md")
    parser.add_argument("--out", type=Path, default=ROOT / "docs" / "manuel-utilisation.pdf")
    parser.add_argument("--title", default="Manuel d'utilisation")
    args = parser.parse_args()
    version = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"][
        "version"
    ]
    pdf = ManualPDF(version, args.title)
    render(args.src.read_text(encoding="utf-8"), pdf, args.src.parent)
    pdf.output(str(args.out))
    print(f"{args.out.relative_to(ROOT)} : {pdf.page_no()} pages (v{version})")


if __name__ == "__main__":
    main()
