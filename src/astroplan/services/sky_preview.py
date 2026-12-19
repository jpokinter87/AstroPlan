"""Proxy et cache disque local pour les aperçus de ciel DSS2 (CDS hips2fits)."""

from __future__ import annotations

import asyncio
import hashlib
import io
import os
from dataclasses import dataclass
from pathlib import Path

import httpx
from PIL import Image

HIPS2FITS_URL = "https://alasky.cds.unistra.fr/hips-image-services/hips2fits"

# Liste blanche stricte des relevés HiPS libres exposés (aucune URL arbitraire).
SKY_SURVEYS: dict[str, str] = {
    "dss2": "CDS/P/DSS2/color",
    "panstarrs": "CDS/P/PanSTARRS/DR1/color-z-zg-g",
    "legacy": "CDS/P/DESI-Legacy-Surveys/DR10/color",
}


@dataclass(frozen=True)
class SkyPreviewResult:
    image_bytes: bytes | None
    content_type: str
    from_cache: bool
    offline_fallback: bool


class SkyPreviewService:
    """Télécharge et met en cache localement les vignettes DSS2 / Pan-STARRS / Legacy."""

    def __init__(self, cache_dir: Path, timeout_sec: float = 5.0) -> None:
        self.cache_dir = cache_dir
        self.timeout_sec = timeout_sec
        self.cache_dir.mkdir(parents=True, exist_ok=True)

    def _cache_path(
        self,
        ra_deg: float,
        dec_deg: float,
        fov_deg: float,
        size_px: int,
        survey: str = "dss2",
    ) -> Path:
        # Quantification douce pour maximiser les hits de cache (préfixe dss2_ préservé)
        # Préfixe v2 : invalide les anciens JPEG aux zones hors couverture rendues en blanc
        key = f"v2_{survey}_{ra_deg:.3f}_{dec_deg:.3f}_{fov_deg:.3f}_{size_px}"
        digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:20]
        return self.cache_dir / f"{digest}.jpg"

    @staticmethod
    def _read_cached(path: Path) -> bytes | None:
        if path.is_file() and path.stat().st_size > 0:
            return path.read_bytes()
        return None

    @staticmethod
    def _png_to_jpeg_on_black(png_bytes: bytes) -> bytes | None:
        """Aplatit le PNG hips2fits sur fond noir (le JPEG direct rend le vide en blanc).

        Renvoie None si le champ est entièrement hors couverture du relevé.
        """
        with Image.open(io.BytesIO(png_bytes)) as img:
            rgba = img.convert("RGBA")
        if rgba.getchannel("A").getextrema()[1] == 0:
            return None
        flat = Image.new("RGB", rgba.size, (0, 0, 0))
        flat.paste(rgba, mask=rgba.getchannel("A"))
        out = io.BytesIO()
        flat.save(out, format="JPEG", quality=90)
        return out.getvalue()

    @staticmethod
    def _write_atomic(path: Path, data: bytes) -> None:
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(data)
        os.replace(tmp, path)

    async def fetch_cutout(
        self,
        ra_deg: float,
        dec_deg: float,
        fov_deg: float,
        size_px: int = 512,
        survey: str = "dss2",
    ) -> SkyPreviewResult:
        survey_key = survey if survey in SKY_SURVEYS else "dss2"
        hips_id = SKY_SURVEYS[survey_key]
        clamped_fov = max(0.08, min(15.0, fov_deg))
        clamped_size = max(128, min(1600, size_px))
        path = self._cache_path(ra_deg, dec_deg, clamped_fov, clamped_size, survey_key)

        cached_bytes = await asyncio.to_thread(self._read_cached, path)
        if cached_bytes is not None:
            return SkyPreviewResult(
                image_bytes=cached_bytes,
                content_type="image/jpeg",
                from_cache=True,
                offline_fallback=False,
            )

        params = {
            "hips": hips_id,
            "ra": f"{ra_deg:.5f}",
            "dec": f"{dec_deg:.5f}",
            "fov": f"{clamped_fov:.4f}",
            "width": str(clamped_size),
            "height": str(clamped_size),
            "projection": "TAN",
            "format": "png",
        }
        timeout = max(self.timeout_sec, 12.0) if clamped_size > 1024 else self.timeout_sec
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                resp = await client.get(HIPS2FITS_URL, params=params)
                resp.raise_for_status()
                ctype = resp.headers.get("content-type", "")
                if not resp.content or "image" not in ctype.lower():
                    return SkyPreviewResult(
                        image_bytes=None,
                        content_type="image/jpeg",
                        from_cache=False,
                        offline_fallback=True,
                    )
                try:
                    jpeg = await asyncio.to_thread(self._png_to_jpeg_on_black, resp.content)
                except OSError:  # PNG tronqué ou illisible (UnidentifiedImageError compris)
                    return SkyPreviewResult(
                        image_bytes=None,
                        content_type="image/jpeg",
                        from_cache=False,
                        offline_fallback=True,
                    )
                if jpeg is None:
                    return SkyPreviewResult(
                        image_bytes=None,
                        content_type="image/jpeg",
                        from_cache=False,
                        offline_fallback=False,
                    )
                await asyncio.to_thread(self._write_atomic, path, jpeg)
                return SkyPreviewResult(
                    image_bytes=jpeg,
                    content_type="image/jpeg",
                    from_cache=False,
                    offline_fallback=False,
                )
        except httpx.HTTPError:
            return SkyPreviewResult(
                image_bytes=None,
                content_type="image/jpeg",
                from_cache=False,
                offline_fallback=True,
            )
