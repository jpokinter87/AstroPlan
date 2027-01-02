"""Modèles de domaine typés pour AstroPlan."""

from __future__ import annotations

from datetime import date, datetime
from enum import StrEnum

from pydantic import AwareDatetime, BaseModel, Field, field_validator


class RigCategory(StrEnum):
    REFRACTOR = "refractor"
    NEWTONIAN = "newtonian"
    SCT = "sct"
    LENS = "lens"
    SMART_TELESCOPE = "smart_telescope"
    OTHER = "other"


class SensorType(StrEnum):
    OSC = "OSC"
    MONO = "MONO"


class FilterCode(StrEnum):
    UV_IR_CUT = "UV_IR_CUT"
    L_PRO = "L_PRO"
    CLS_UHC = "CLS_UHC"
    DUAL_HA_OIII = "DUAL_HA_OIII"
    DUAL_SII_OIII = "DUAL_SII_OIII"
    L = "L"
    R = "R"
    G = "G"
    B = "B"
    HA = "HA"
    OIII = "OIII"
    SII = "SII"
    NONE = "NONE"


class ObjectType(StrEnum):
    HII = "HII"  # Nébuleuse en émission
    SNR = "SNR"  # Rémanent de supernova
    PN = "PN"  # Nébuleuse planétaire
    RN = "RN"  # Nébuleuse par réflexion
    DN = "DN"  # Nébuleuse obscure
    G = "G"  # Galaxie
    GCL = "GCl"  # Amas globulaire
    OCL = "OCl"  # Amas ouvert
    MIX = "MIX"  # Nébuleuse mixte (émission & réflexion)
    COMET = "COMET"  # Comète (éphéméride orbitale calculée hors-ligne)


class Difficulty(StrEnum):
    EASY = "facile"
    MEDIUM = "intermediaire"
    HARD = "difficile"


class SkyLevel(StrEnum):
    """Qualité de ciel minimale exigée par une cible (de la ville au ciel noir)."""

    CITY = "CITY"
    SUBURBAN = "SUBURBAN"
    RURAL = "RURAL"
    DARK = "DARK"


class FramingStatus(StrEnum):
    TOO_SMALL = "TOO_SMALL"
    OPTIMAL = "OPTIMAL"
    TIGHT = "TIGHT"
    MOSAIC_REQUIRED = "MOSAIC_REQUIRED"
    MOSAIC_TOO_LARGE = "MOSAIC_TOO_LARGE"


class TwilightMode(StrEnum):
    ASTRONOMICAL = "astronomical"
    NAUTICAL = "nautical"
    CIVIL = "civil"


class ProjectStatus(StrEnum):
    TODO = "todo"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"


class HorizonPoint(BaseModel):
    azimuth_deg: float = Field(ge=0.0, lt=360.0)
    altitude_deg: float = Field(ge=0.0, le=90.0)


class Site(BaseModel):
    id: str = ""
    name: str
    latitude_deg: float = Field(ge=-90.0, le=90.0)
    longitude_deg: float = Field(ge=-180.0, le=180.0)
    elevation_m: float = Field(default=0.0, ge=-500.0, le=9000.0)
    timezone: str = ""
    bortle_class: int = Field(default=5, ge=1, le=9)
    min_useful_altitude_deg: float = Field(default=20.0, ge=0.0, le=85.0)
    horizon_points: list[HorizonPoint] = Field(default_factory=list)
    is_default: bool = False


class Rig(BaseModel):
    id: str = ""
    name: str
    category: RigCategory = RigCategory.REFRACTOR
    focal_length_mm: float = Field(gt=0.0, allow_inf_nan=False)
    aperture_mm: float = Field(gt=0.0, allow_inf_nan=False)
    reducer_factor: float = Field(default=1.0, gt=0.1, le=10.0)
    camera_name: str = ""
    sensor_width_mm: float = Field(gt=0.0, allow_inf_nan=False)
    sensor_height_mm: float = Field(gt=0.0, allow_inf_nan=False)
    pixel_size_um: float = Field(gt=0.0, allow_inf_nan=False)
    sensor_type: SensorType = SensorType.OSC
    allow_camera_rotation: bool = True
    owned_filters: list[FilterCode] = Field(default_factory=list)
    mosaic_overlap_pct: float = Field(default=15.0, ge=5.0, le=50.0)
    max_mosaic_panels: int = Field(default=4, ge=1, le=9)
    max_wind_kmh: float | None = Field(default=None, ge=5.0, le=120.0, allow_inf_nan=False)
    is_default: bool = False


class OpticsSummary(BaseModel):
    effective_focal_length_mm: float
    f_ratio: float
    fov_width_deg: float
    fov_height_deg: float
    fov_diagonal_deg: float
    pixel_scale_arcsec: float


class MosaicPanel(BaseModel):
    label: str
    row: int
    col: int
    ra_deg: float
    dec_deg: float


class FramingAnalysis(BaseModel):
    status: FramingStatus
    rows: int
    cols: int
    total_panels: int
    camera_pa_deg: float
    fill_ratio: float
    target_pixels_major: float
    effective_fov_width_deg: float
    effective_fov_height_deg: float
    overlap_pct: float
    minutes_per_panel: float | None = None
    panels: list[MosaicPanel] = Field(default_factory=list)
    note_fr: str = ""
    center_ra_deg: float | None = None
    center_dec_deg: float | None = None


class NearbyTarget(BaseModel):
    """Objet du catalogue situé à proximité d'une cible dans le plan tangent du ciel."""

    id: str
    common_name_fr: str = ""
    object_type: ObjectType
    ra_deg: float
    dec_deg: float
    major_axis_arcmin: float
    minor_axis_arcmin: float
    position_angle_deg: float | None = None
    separation_arcmin: float
    xi_deg: float
    eta_deg: float
    mid_ra_deg: float
    mid_dec_deg: float


class FilterShare(BaseModel):
    """Part recommandée d'un filtre sur un projet ou un créneau."""

    filter_code: FilterCode
    pct: int = Field(ge=1, le=100)
    minutes: float | None = None
    logged_minutes: float = 0.0


class FilterRecommendation(BaseModel):
    strategy_name: str
    ideal_filters: list[FilterCode]
    matched_owned_filters: list[FilterCode]
    missing_filter_hint: str | None = None
    moon_warning: str | None = None
    rationale_fr: str
    filter_shares: list[FilterShare] = Field(default_factory=list)
    split_hint_fr: str | None = None


class Target(BaseModel):
    id: str
    catalog_ids: list[str] = Field(default_factory=list)
    common_name_fr: str = ""
    constellation: str = ""
    ra_deg: float = Field(ge=0.0, lt=360.0)
    dec_deg: float = Field(ge=-90.0, le=90.0)
    major_axis_arcmin: float = Field(gt=0.0)
    minor_axis_arcmin: float = Field(gt=0.0)
    position_angle_deg: float | None = Field(default=None, ge=0.0, lt=360.0)
    magnitude: float | None = None
    surface_brightness: float | None = None
    object_type: ObjectType
    description_fr: str = ""
    difficulty: Difficulty = Difficulty.MEDIUM
    curated_rank: int | None = None
    # Objet du catalogue étendu Stellarium : trouvable par la recherche et épinglable,
    # jamais proposé automatiquement (suggestions, plan, saisons).
    extended: bool = False
    # Surcharges optionnelles du catalogue curé (sinon estimées, cf. domain/requirements.py).
    min_sky: SkyLevel | None = None
    integration_hours: tuple[float, float] | None = None

    @field_validator("constellation")
    @classmethod
    def _merge_serpens(cls, value: str) -> str:
        """OpenNGC coupe le Serpent en Se1 (Tête) et Se2 (Queue) : une seule constellation."""
        return "Ser" if value in ("Se1", "Se2") else value


class VisibilityInterval(BaseModel):
    start_utc: datetime
    end_utc: datetime
    duration_minutes: float
    start_azimuth_deg: float
    end_azimuth_deg: float
    max_altitude_deg: float
    mean_altitude_deg: float


class TargetVisibility(BaseModel):
    target_id: str
    intervals: list[VisibilityInterval] = Field(default_factory=list)
    total_visible_minutes: float = 0.0
    max_altitude_deg: float = 0.0
    # Azimut au point le plus haut de la visibilité (None si jamais visible).
    best_azimuth_deg: float | None = None
    transit_utc: datetime | None = None
    transit_altitude_deg: float | None = None
    min_moon_separation_deg: float | None = None
    moon_up_during_visibility: bool = False
    sample_times_utc: list[datetime] = Field(default_factory=list)
    sample_altitudes_deg: list[float] = Field(default_factory=list)
    sample_azimuths_deg: list[float] = Field(default_factory=list)


class MoonSummary(BaseModel):
    illumination_pct: float
    phase_name_fr: str
    rise_utc: datetime | None = None
    set_utc: datetime | None = None
    max_altitude_deg: float
    sample_times_utc: list[datetime] = Field(default_factory=list)
    sample_altitudes_deg: list[float] = Field(default_factory=list)
    sample_azimuths_deg: list[float] = Field(default_factory=list)


class NightBounds(BaseModel):
    night_date: date
    twilight_mode: TwilightMode
    effective_twilight_mode: TwilightMode
    sunset_utc: datetime | None = None
    sunrise_utc: datetime | None = None
    night_start_utc: datetime
    night_end_utc: datetime
    duration_minutes: float
    warning_fr: str | None = None


class ScoreBreakdown(BaseModel):
    total: float
    visibility: float
    framing: float
    conditions: float
    interest: float
    journal: float


class ExposureAdvice(BaseModel):
    """Temps de pose total conseillé et créneau à lui consacrer (cf. domain/exposure.py)."""

    total_hours: float
    # Même calcul sans Lune : objectif à viser sur plusieurs nuits
    moonless_hours: float
    # Total moins les heures déjà consignées au journal
    remaining_hours: float
    # Créneau conseillé cette nuit (None : cible non visible ou temps déjà atteint)
    slot_start_utc: datetime | None = None
    slot_end_utc: datetime | None = None
    slot_minutes: float = 0.0
    # Part du temps restant réalisable cette nuit, et nuits semblables nécessaires
    tonight_pct: float = 0.0
    nights: int | None = None
    rationale_fr: str = ""


class PlannedSlot(BaseModel):
    target: Target
    start_utc: AwareDatetime
    end_utc: AwareDatetime
    duration_minutes: float
    max_altitude_deg: float
    mean_altitude_deg: float
    transit_utc: datetime | None = None
    meridian_flip_in_slot: bool = False
    min_moon_separation_deg: float | None = None
    framing: FramingAnalysis
    filters: FilterRecommendation
    score: ScoreBreakdown
    warnings_fr: list[str] = Field(default_factory=list)
    project_status: ProjectStatus | None = None
    logged_hours: float = 0.0
    # Absent des sessions sauvegardées avant la v0.60.0
    exposure: ExposureAdvice | None = None


class NightPlan(BaseModel):
    rank: int = 1
    total_score: float
    coverage_pct: float
    slots: list[PlannedSlot]
    warnings_fr: list[str] = Field(default_factory=list)


class ObservationLog(BaseModel):
    id: str = ""
    target_id: str
    session_date: date
    site_id: str | None = None
    rig_id: str | None = None
    filter_used: FilterCode = FilterCode.NONE
    exposure_count: int = Field(ge=1)
    sub_exposure_sec: float = Field(gt=0.0, allow_inf_nan=False)
    total_minutes: float = Field(ge=0.0, allow_inf_nan=False)
    notes: str = ""


class ObservationProject(BaseModel):
    target_id: str
    status: ProjectStatus = ProjectStatus.TODO
    goal_hours: float = Field(default=4.0, ge=0.0)
    notes: str = ""
    total_minutes: float = 0.0
    progress_pct: float = 0.0
    minutes_by_filter: dict[str, float] = Field(default_factory=dict)
    logs: list[ObservationLog] = Field(default_factory=list)
