"""Proxy et cache disque local pour les aperçus de ciel DSS2 (CDS hips2fits)."""

from __future__ import annotations

import asyncio
import hashlib
import os
from dataclasses import dataclass
from pathlib import Path

import httpx

HIPS2FITS_URL = "https://alasky.cds.unistra.fr/hips-image-services/hips2fits"


@dataclass(frozen=True)
class SkyPreviewResult:
    image_bytes: bytes | None
    content_type: str
    from_cache: bool
    offline_fallback: bool


class SkyPreviewService:
    """Télécharge et met en cache localement les vignettes DSS2 pour le cadrage / mosaïque."""

    def __init__(self, cache_dir: Path, timeout_sec: float = 5.0) -> None:
        self.cache_dir = cache_dir
        self.timeout_sec = timeout_sec
        self.cache_dir.mkdir(parents=True, exist_ok=True)

    def _cache_path(self, ra_deg: float, dec_deg: float, fov_deg: float, size_px: int) -> Path:
        # Quantification douce pour maximiser les hits de cache
        key = f"dss2_{ra_deg:.3f}_{dec_deg:.3f}_{fov_deg:.3f}_{size_px}"
        digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:20]
        return self.cache_dir / f"{digest}.jpg"

    @staticmethod
    def _read_cached(path: Path) -> bytes | None:
        if path.is_file() and path.stat().st_size > 0:
            return path.read_bytes()
        return None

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
    ) -> SkyPreviewResult:
        clamped_fov = max(0.08, min(15.0, fov_deg))
        clamped_size = max(128, min(1024, size_px))
        path = self._cache_path(ra_deg, dec_deg, clamped_fov, clamped_size)

        cached_bytes = await asyncio.to_thread(self._read_cached, path)
        if cached_bytes is not None:
            return SkyPreviewResult(
                image_bytes=cached_bytes,
                content_type="image/jpeg",
                from_cache=True,
                offline_fallback=False,
            )

        params = {
            "hips": "CDS/P/DSS2/color",
            "ra": f"{ra_deg:.5f}",
            "dec": f"{dec_deg:.5f}",
            "fov": f"{clamped_fov:.4f}",
            "width": str(clamped_size),
            "height": str(clamped_size),
            "projection": "TAN",
            "format": "jpg",
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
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
                await asyncio.to_thread(self._write_atomic, path, resp.content)
                return SkyPreviewResult(
                    image_bytes=resp.content,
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
