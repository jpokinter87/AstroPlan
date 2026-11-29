"""Bibliothèque de préréglages modifiables (télescopes, caméras/APN, smart telescopes, filtres)."""

from __future__ import annotations

from pydantic import BaseModel

from astroplan.domain.models import FilterCode, RigCategory, SensorType


class TelescopePreset(BaseModel):
    id: str
    name: str
    category: RigCategory
    focal_length_mm: float
    aperture_mm: float
    reducer_factor: float = 1.0


class CameraPreset(BaseModel):
    id: str
    name: str
    sensor_width_mm: float
    sensor_height_mm: float
    pixel_size_um: float
    sensor_type: SensorType


class SmartTelescopePreset(BaseModel):
    id: str
    name: str
    focal_length_mm: float
    aperture_mm: float
    camera_name: str
    sensor_width_mm: float
    sensor_height_mm: float
    pixel_size_um: float
    sensor_type: SensorType
    allow_camera_rotation: bool
    owned_filters: list[FilterCode]


class FilterMeta(BaseModel):
    code: FilterCode
    label_fr: str
    category: str


TELESCOPE_PRESETS: list[TelescopePreset] = [
    TelescopePreset(
        id="samyang_135",
        name="Objectif 135mm f/2 (Samyang / Rokinon)",
        category=RigCategory.LENS,
        focal_length_mm=135.0,
        aperture_mm=67.5,
    ),
    TelescopePreset(
        id="redcat_51",
        name="William Optics RedCat 51 (250 mm, f/4.9)",
        category=RigCategory.REFRACTOR,
        focal_length_mm=250.0,
        aperture_mm=51.0,
    ),
    TelescopePreset(
        id="askar_fra400",
        name="Askar FRA400 (400 mm, f/5.6)",
        category=RigCategory.REFRACTOR,
        focal_length_mm=400.0,
        aperture_mm=72.0,
    ),
    TelescopePreset(
        id="esprit_80",
        name="Sky-Watcher Esprit 80ED (400 mm, f/5)",
        category=RigCategory.REFRACTOR,
        focal_length_mm=400.0,
        aperture_mm=80.0,
    ),
    TelescopePreset(
        id="sw_72ed",
        name="Sky-Watcher Evostar 72ED + réd. 0.85x",
        category=RigCategory.REFRACTOR,
        focal_length_mm=420.0,
        aperture_mm=72.0,
        reducer_factor=0.85,
    ),
    TelescopePreset(
        id="evolux_82ed",
        name="Sky-Watcher Evolux 82ED + réd. 0.9x",
        category=RigCategory.REFRACTOR,
        focal_length_mm=530.0,
        aperture_mm=82.0,
        reducer_factor=0.9,
    ),
    TelescopePreset(
        id="esprit_100",
        name="Sky-Watcher Esprit 100ED (550 mm, f/5.5)",
        category=RigCategory.REFRACTOR,
        focal_length_mm=550.0,
        aperture_mm=100.0,
    ),
    TelescopePreset(
        id="newton_150_750",
        name="Newton 150/750 (f/5)",
        category=RigCategory.NEWTONIAN,
        focal_length_mm=750.0,
        aperture_mm=150.0,
    ),
    TelescopePreset(
        id="newton_200_800",
        name="Newton 200/800 (f/4)",
        category=RigCategory.NEWTONIAN,
        focal_length_mm=800.0,
        aperture_mm=200.0,
    ),
    TelescopePreset(
        id="newton_200_1000",
        name="Newton 200/1000 (f/5)",
        category=RigCategory.NEWTONIAN,
        focal_length_mm=1000.0,
        aperture_mm=200.0,
    ),
    TelescopePreset(
        id="c8_reducer",
        name="Celestron C8 + réducteur 0.63x (1280 mm)",
        category=RigCategory.SCT,
        focal_length_mm=2032.0,
        aperture_mm=203.0,
        reducer_factor=0.63,
    ),
    TelescopePreset(
        id="c14",
        name="Celestron C14 (3910 mm, f/11)",
        category=RigCategory.SCT,
        focal_length_mm=3910.0,
        aperture_mm=356.0,
    ),
    TelescopePreset(
        id="edgehd14_reducer",
        name="Celestron EdgeHD 14 + réducteur 0.7x (2737 mm, f/7.7)",
        category=RigCategory.SCT,
        focal_length_mm=3910.0,
        aperture_mm=356.0,
        reducer_factor=0.7,
    ),
    TelescopePreset(
        id="c14_hyperstar",
        name="Celestron C14 + HyperStar (675 mm, f/1.9)",
        category=RigCategory.SCT,
        focal_length_mm=675.0,
        aperture_mm=356.0,
    ),
]

CAMERA_PRESETS: list[CameraPreset] = [
    CameraPreset(
        id="asi533mc",
        name="ZWO ASI533MC Pro (OSC, carré 11.3 mm)",
        sensor_width_mm=11.31,
        sensor_height_mm=11.31,
        pixel_size_um=3.76,
        sensor_type=SensorType.OSC,
    ),
    CameraPreset(
        id="asi533mm",
        name="ZWO ASI533MM Pro (Mono, carré 11.3 mm)",
        sensor_width_mm=11.31,
        sensor_height_mm=11.31,
        pixel_size_um=3.76,
        sensor_type=SensorType.MONO,
    ),
    CameraPreset(
        id="asi2600mc",
        name="ZWO ASI2600MC Pro (OSC, APS-C 23.5×15.7 mm)",
        sensor_width_mm=23.5,
        sensor_height_mm=15.7,
        pixel_size_um=3.76,
        sensor_type=SensorType.OSC,
    ),
    CameraPreset(
        id="asi2600mm",
        name="ZWO ASI2600MM Pro (Mono, APS-C 23.5×15.7 mm)",
        sensor_width_mm=23.5,
        sensor_height_mm=15.7,
        pixel_size_um=3.76,
        sensor_type=SensorType.MONO,
    ),
    CameraPreset(
        id="asi585mc",
        name="ZWO ASI585MC Pro (OSC, 11.1×6.3 mm)",
        sensor_width_mm=11.14,
        sensor_height_mm=6.26,
        pixel_size_um=2.9,
        sensor_type=SensorType.OSC,
    ),
    CameraPreset(
        id="asi294mc",
        name="ZWO ASI294MC Pro (OSC, 4/3 19.1×13.0 mm)",
        sensor_width_mm=19.1,
        sensor_height_mm=13.0,
        pixel_size_um=4.63,
        sensor_type=SensorType.OSC,
    ),
    CameraPreset(
        id="apn_apsc",
        name="APN APS-C (Canon / Nikon / Sony 22.3×14.9 mm)",
        sensor_width_mm=22.3,
        sensor_height_mm=14.9,
        pixel_size_um=3.72,
        sensor_type=SensorType.OSC,
    ),
    CameraPreset(
        id="apn_ff",
        name="APN Plein Format 24×36 mm",
        sensor_width_mm=36.0,
        sensor_height_mm=24.0,
        pixel_size_um=5.94,
        sensor_type=SensorType.OSC,
    ),
]

SMART_TELESCOPE_PRESETS: list[SmartTelescopePreset] = [
    SmartTelescopePreset(
        id="seestar_s50",
        name="ZWO Seestar S50 (250 mm f/5)",
        focal_length_mm=250.0,
        aperture_mm=50.0,
        camera_name="Sony IMX462 (intégré)",
        sensor_width_mm=3.13,
        sensor_height_mm=5.57,
        pixel_size_um=2.9,
        sensor_type=SensorType.OSC,
        allow_camera_rotation=False,
        owned_filters=[FilterCode.UV_IR_CUT, FilterCode.DUAL_HA_OIII],
    ),
    SmartTelescopePreset(
        id="seestar_s50_pro",
        name="ZWO Seestar S50 Pro (260 mm f/5.2)",
        focal_length_mm=260.0,
        aperture_mm=50.0,
        camera_name='OmniVision OS08B10 4K 1/1.2" (intégré, portrait 9:16)',
        sensor_width_mm=6.26,
        sensor_height_mm=11.14,
        pixel_size_um=2.9,
        sensor_type=SensorType.OSC,
        allow_camera_rotation=False,
        owned_filters=[FilterCode.UV_IR_CUT, FilterCode.DUAL_HA_OIII],
    ),
    SmartTelescopePreset(
        id="seestar_s30",
        name="ZWO Seestar S30 (150 mm f/5)",
        focal_length_mm=150.0,
        aperture_mm=30.0,
        camera_name="Sony IMX662 (intégré)",
        sensor_width_mm=3.13,
        sensor_height_mm=5.57,
        pixel_size_um=2.9,
        sensor_type=SensorType.OSC,
        allow_camera_rotation=False,
        owned_filters=[FilterCode.UV_IR_CUT, FilterCode.DUAL_HA_OIII],
    ),
    SmartTelescopePreset(
        id="seestar_s30_pro",
        name="ZWO Seestar S30 Pro (160 mm f/5.3)",
        focal_length_mm=160.0,
        aperture_mm=30.0,
        camera_name='Sony IMX585 4K 1/1.2" (intégré, portrait 9:16)',
        sensor_width_mm=6.26,
        sensor_height_mm=11.14,
        pixel_size_um=2.9,
        sensor_type=SensorType.OSC,
        allow_camera_rotation=False,
        owned_filters=[FilterCode.UV_IR_CUT, FilterCode.DUAL_HA_OIII],
    ),
    SmartTelescopePreset(
        id="dwarf_3",
        name="Dwarflab Dwarf 3 (150 mm f/4.3)",
        focal_length_mm=150.0,
        aperture_mm=35.0,
        camera_name="Sony IMX678 (intégré)",
        sensor_width_mm=7.68,
        sensor_height_mm=4.32,
        pixel_size_um=2.0,
        sensor_type=SensorType.OSC,
        allow_camera_rotation=False,
        owned_filters=[FilterCode.UV_IR_CUT, FilterCode.DUAL_HA_OIII],
    ),
    SmartTelescopePreset(
        id="dwarf_draco",
        name="DWARFLAB Draco (340 mm f/3.8)",
        focal_length_mm=340.0,
        aperture_mm=90.0,
        camera_name='OmniVision OV50Q40 1/1.3" (bin 2×2 ciel profond)',
        sensor_width_mm=9.83,
        sensor_height_mm=7.37,
        pixel_size_um=2.4,
        sensor_type=SensorType.OSC,
        allow_camera_rotation=True,
        owned_filters=[FilterCode.UV_IR_CUT, FilterCode.DUAL_HA_OIII],
    ),
    SmartTelescopePreset(
        id="dwarf_draco_sho",
        name="DWARFLAB Draco SHO (340 mm f/3.8)",
        focal_length_mm=340.0,
        aperture_mm=90.0,
        camera_name='OmniVision OV50Q40 1/1.3" (bin 2×2 ciel profond)',
        sensor_width_mm=9.83,
        sensor_height_mm=7.37,
        pixel_size_um=2.4,
        sensor_type=SensorType.OSC,
        allow_camera_rotation=True,
        owned_filters=[
            FilterCode.UV_IR_CUT,
            FilterCode.DUAL_HA_OIII,
            FilterCode.DUAL_SII_OIII,
        ],
    ),
    SmartTelescopePreset(
        id="vespera_2",
        name="Vaonis Vespera II (250 mm f/5)",
        focal_length_mm=250.0,
        aperture_mm=50.0,
        camera_name="Sony IMX585 (intégré)",
        sensor_width_mm=11.14,
        sensor_height_mm=6.26,
        pixel_size_um=2.9,
        sensor_type=SensorType.OSC,
        allow_camera_rotation=False,
        owned_filters=[FilterCode.UV_IR_CUT, FilterCode.DUAL_HA_OIII],
    ),
]

FILTER_CATALOG: list[FilterMeta] = [
    FilterMeta(code=FilterCode.UV_IR_CUT, label_fr="UV/IR Cut (Luminance OSC)", category="OSC"),
    FilterMeta(
        code=FilterCode.L_PRO, label_fr="Anti-PL large bande (L-Pro / IDAS)", category="OSC"
    ),
    FilterMeta(code=FilterCode.CLS_UHC, label_fr="CLS / UHC", category="OSC"),
    FilterMeta(
        code=FilterCode.DUAL_HA_OIII,
        label_fr="Dual-Band Ha/OIII (L-Extreme / L-Ultimate / ALP-T / IDAS NBZ-II)",
        category="OSC",
    ),
    FilterMeta(
        code=FilterCode.DUAL_SII_OIII,
        label_fr="Dual-Band SII/OIII (Askar D2)",
        category="OSC",
    ),
    FilterMeta(code=FilterCode.L, label_fr="Luminance (L)", category="MONO"),
    FilterMeta(code=FilterCode.R, label_fr="Rouge (R)", category="MONO"),
    FilterMeta(code=FilterCode.G, label_fr="Vert (G)", category="MONO"),
    FilterMeta(code=FilterCode.B, label_fr="Bleu (B)", category="MONO"),
    FilterMeta(code=FilterCode.HA, label_fr="H-Alpha (Ha 3–7 nm)", category="MONO"),
    FilterMeta(code=FilterCode.OIII, label_fr="Oxygène III (OIII 3–7 nm)", category="MONO"),
    FilterMeta(code=FilterCode.SII, label_fr="Soufre II (SII 3–7 nm)", category="MONO"),
]
