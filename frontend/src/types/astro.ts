export type RigCategory =
  | "refractor"
  | "newtonian"
  | "sct"
  | "lens"
  | "smart_telescope"
  | "other";

export type SensorType = "OSC" | "MONO";

export type FilterCode =
  | "UV_IR_CUT"
  | "L_PRO"
  | "CLS_UHC"
  | "DUAL_HA_OIII"
  | "DUAL_SII_OIII"
  | "L"
  | "R"
  | "G"
  | "B"
  | "HA"
  | "OIII"
  | "SII"
  | "NONE";

export type ObjectType =
  | "HII"
  | "SNR"
  | "PN"
  | "RN"
  | "DN"
  | "G"
  | "GCl"
  | "OCl"
  | "MIX"
  | "COMET";

export type FramingStatus =
  | "TOO_SMALL"
  | "OPTIMAL"
  | "TIGHT"
  | "MOSAIC_REQUIRED"
  | "MOSAIC_TOO_LARGE";

export type TwilightMode = "astronomical" | "nautical" | "civil";

export type ProjectStatus = "todo" | "in_progress" | "completed";

export interface HorizonPoint {
  azimuth_deg: number;
  altitude_deg: number;
}

export interface Site {
  id: string;
  name: string;
  latitude_deg: number;
  longitude_deg: number;
  elevation_m: number;
  timezone: string;
  bortle_class: number;
  min_useful_altitude_deg: number;
  horizon_points: HorizonPoint[];
  is_default: boolean;
}

/** Ce que change (ou changerait, en aperçu) l'import d'une configuration exportée. */
export interface ImportReport {
  dry_run: boolean;
  sites_new: string[];
  sites_updated: string[];
  sites_unchanged: string[];
  rigs_new: string[];
  rigs_updated: string[];
  rigs_unchanged: string[];
  orientations_new: number;
  orientations_updated: number;
  default_site_name: string | null;
  default_rig_name: string | null;
}

export interface Rig {
  id: string;
  name: string;
  category: RigCategory;
  focal_length_mm: number;
  aperture_mm: number;
  reducer_factor: number;
  camera_name: string;
  sensor_width_mm: number;
  sensor_height_mm: number;
  pixel_size_um: number;
  sensor_type: SensorType;
  allow_camera_rotation: boolean;
  owned_filters: FilterCode[];
  mosaic_overlap_pct: number;
  max_mosaic_panels: number;
  max_wind_kmh?: number | null;
  is_default: boolean;
}

export interface OpticsSummary {
  effective_focal_length_mm: number;
  f_ratio: number;
  fov_width_deg: number;
  fov_height_deg: number;
  fov_diagonal_deg: number;
  pixel_scale_arcsec: number;
}

export interface RigWithOptics {
  rig: Rig;
  optics: OpticsSummary;
}

export interface PresetsResponse {
  telescopes: Array<{
    id: string;
    name: string;
    category: RigCategory;
    focal_length_mm: number;
    aperture_mm: number;
    reducer_factor: number;
  }>;
  cameras: Array<{
    id: string;
    name: string;
    sensor_width_mm: number;
    sensor_height_mm: number;
    pixel_size_um: number;
    sensor_type: SensorType;
  }>;
  smart_telescopes: Array<{
    id: string;
    name: string;
    focal_length_mm: number;
    aperture_mm: number;
    camera_name: string;
    sensor_width_mm: number;
    sensor_height_mm: number;
    pixel_size_um: number;
    sensor_type: SensorType;
    allow_camera_rotation: boolean;
    owned_filters: FilterCode[];
  }>;
  filters: Array<{
    code: FilterCode;
    label_fr: string;
    category: string;
  }>;
}

export interface Target {
  id: string;
  catalog_ids: string[];
  common_name_fr: string;
  constellation: string;
  ra_deg: number;
  dec_deg: number;
  major_axis_arcmin: number;
  minor_axis_arcmin: number;
  position_angle_deg: number | null;
  magnitude: number | null;
  surface_brightness: number | null;
  object_type: ObjectType;
  description_fr: string;
  difficulty: "facile" | "intermediaire" | "difficile";
  curated_rank: number | null;
  /** Objet du catalogue étendu Stellarium : trouvable et épinglable, jamais suggéré. */
  extended?: boolean;
  min_sky: SkyLevel | null;
  integration_hours: [number, number] | null;
}

export type SkyLevel = "CITY" | "SUBURBAN" | "RURAL" | "DARK";

export interface TargetRequirements {
  min_sky: SkyLevel;
  max_bortle: number;
  integration_hours: [number, number];
  source: "catalog" | "estimate";
}

export interface MosaicPanel {
  label: string;
  row: number;
  col: number;
  ra_deg: number;
  dec_deg: number;
}

export interface FramingAnalysis {
  status: FramingStatus;
  rows: number;
  cols: number;
  total_panels: number;
  camera_pa_deg: number;
  fill_ratio: number;
  target_pixels_major: number;
  effective_fov_width_deg: number;
  effective_fov_height_deg: number;
  overlap_pct: number;
  minutes_per_panel: number | null;
  panels: MosaicPanel[];
  note_fr: string;
  center_ra_deg?: number | null;
  center_dec_deg?: number | null;
}

export interface NearbyTarget {
  id: string;
  common_name_fr: string;
  object_type: ObjectType;
  ra_deg: number;
  dec_deg: number;
  major_axis_arcmin: number;
  minor_axis_arcmin: number;
  position_angle_deg: number | null;
  separation_arcmin: number;
  xi_deg: number;
  eta_deg: number;
  mid_ra_deg: number;
  mid_dec_deg: number;
}

export interface RigComparisonItem {
  rig_id: string;
  rig_name: string;
  category: RigCategory;
  fov_width_deg: number;
  fov_height_deg: number;
  pixel_scale_arcsec: number;
  framing_status: FramingStatus;
  rows: number;
  cols: number;
  total_panels: number;
  target_pixels_major: number;
  exposure_total_hours: number;
  tonight_pct: number;
  filter_strategy_name: string;
  has_recommended_filter: boolean;
  recommended: boolean;
}

export interface FilterShare {
  filter_code: FilterCode;
  pct: number;
  minutes?: number | null;
  logged_minutes?: number;
}

export interface FilterRecommendation {
  strategy_name: string;
  ideal_filters: FilterCode[];
  matched_owned_filters: FilterCode[];
  missing_filter_hint: string | null;
  moon_warning: string | null;
  rationale_fr: string;
  filter_shares?: FilterShare[];
  split_hint_fr?: string | null;
}

export interface VisibilityInterval {
  start_utc: string;
  end_utc: string;
  duration_minutes: number;
  start_azimuth_deg: number;
  end_azimuth_deg: number;
  max_altitude_deg: number;
  mean_altitude_deg: number;
}

export interface TargetVisibility {
  target_id: string;
  intervals: VisibilityInterval[];
  total_visible_minutes: number;
  max_altitude_deg: number;
  best_azimuth_deg: number | null;
  transit_utc: string | null;
  transit_altitude_deg: number | null;
  min_moon_separation_deg: number | null;
  moon_up_during_visibility: boolean;
  sample_times_utc: string[];
  sample_altitudes_deg: number[];
  sample_azimuths_deg: number[];
}

export interface MoonSummary {
  illumination_pct: number;
  phase_name_fr: string;
  rise_utc: string | null;
  set_utc: string | null;
  max_altitude_deg: number;
  sample_times_utc: string[];
  sample_altitudes_deg: number[];
  sample_azimuths_deg?: number[];
}

export interface NightBounds {
  night_date: string;
  twilight_mode: TwilightMode;
  effective_twilight_mode: TwilightMode;
  sunset_utc: string | null;
  sunrise_utc: string | null;
  night_start_utc: string;
  night_end_utc: string;
  duration_minutes: number;
  warning_fr: string | null;
}

export interface ScoreBreakdown {
  total: number;
  visibility: number;
  framing: number;
  conditions: number;
  interest: number;
  journal: number;
}

/** Temps de pose total conseillé et créneau à lui consacrer cette nuit. */
export interface ExposureAdvice {
  total_hours: number;
  /** Même calcul sans Lune : objectif à viser sur plusieurs nuits. */
  moonless_hours: number;
  /** Total moins les heures déjà consignées au journal. */
  remaining_hours: number;
  /** `null` : cible non visible, ou temps conseillé déjà atteint. */
  slot_start_utc: string | null;
  slot_end_utc: string | null;
  slot_minutes: number;
  /** Part du temps restant réalisable cette nuit (0–100). */
  tonight_pct: number;
  nights: number | null;
  rationale_fr: string;
}

export interface PlannedSlot {
  target: Target;
  start_utc: string;
  end_utc: string;
  duration_minutes: number;
  max_altitude_deg: number;
  mean_altitude_deg: number;
  transit_utc: string | null;
  meridian_flip_in_slot: boolean;
  min_moon_separation_deg: number | null;
  framing: FramingAnalysis;
  filters: FilterRecommendation;
  score: ScoreBreakdown;
  warnings_fr: string[];
  project_status: ProjectStatus | null;
  logged_hours: number;
  /** Absent des sessions sauvegardées avant la v0.60.0. */
  exposure?: ExposureAdvice | null;
}

export interface NightPlan {
  rank: number;
  total_score: number;
  coverage_pct: number;
  slots: PlannedSlot[];
  warnings_fr: string[];
}

export interface PlanResponse {
  night_bounds: NightBounds;
  moon: MoonSummary;
  optics: OpticsSummary;
  plans: NightPlan[];
  candidate_count: number;
  warnings_fr: string[];
  curves_by_target: Record<string, TargetVisibility>;
  night_summary: NightSummary;
  next_new_moon_date?: string | null;
}

export type NightCategory = "DARK" | "PARTIAL" | "MOONLIT";
export type FilterVerdict = "IDEAL" | "OK" | "NOT_IDEAL";

export interface NightSegment {
  kind: "twilight" | "dark" | "moon";
  start_utc: string;
  end_utc: string;
}

export interface FamilyVerdict {
  family: "BROADBAND" | "DUAL_BAND" | "HA_SII" | "OIII";
  label_fr: string;
  verdict: FilterVerdict;
}

export interface MixedMoonPhase {
  kind: "dark" | "moon";
  start_utc: string;
  end_utc: string;
  duration_minutes: number;
  label_fr: string;
  recommended_filters_fr: string;
  recommended_types_fr: string;
}

export interface MixedMoonStrategy {
  summary_fr: string;
  phases: MixedMoonPhase[];
}

export interface NightSummary {
  category: NightCategory;
  headline_fr: string;
  illumination_pct: number;
  dark_minutes: number;
  moon_free_dark_minutes: number;
  severity: number;
  segments: NightSegment[];
  filter_verdicts: FamilyVerdict[];
  favored_types: ObjectType[];
  discouraged_types: ObjectType[];
  mixed_strategy?: MixedMoonStrategy | null;
}

export interface SavedSession {
  id: string;
  name: string;
  night_date: string;
  site_id: string;
  rig_id: string;
  target_count: number;
  twilight_mode: TwilightMode;
  plan: NightPlan;
  notes: string;
  created_at: string;
}

export interface CatalogTonightItem {
  target: Target;
  total_visible_minutes: number;
  max_altitude_deg: number;
  best_azimuth_deg: number | null;
  transit_utc: string | null;
  min_moon_separation_deg: number | null;
  framing: FramingAnalysis;
  filters: FilterRecommendation;
  requirements: TargetRequirements;
  exposure: ExposureAdvice;
  project_status: ProjectStatus | null;
  logged_hours: number;
}

export interface CatalogTonightResponse {
  night_bounds: NightBounds;
  moon: MoonSummary;
  optics: OpticsSummary;
  items: CatalogTonightItem[];
  night_summary: NightSummary;
}

export interface TargetNightDetail {
  target: Target;
  visibility: TargetVisibility;
  framing: FramingAnalysis;
  filters: FilterRecommendation;
  optics: OpticsSummary;
  night_bounds: NightBounds;
  moon: MoonSummary;
  requirements: TargetRequirements;
  exposure: ExposureAdvice;
  project_status: ProjectStatus | null;
  logged_hours: number;
}

export interface WeatherHour {
  time_local: string;
  time_utc: string | null;
  cloud_cover_pct: number | null;
  cloud_low_pct: number | null;
  cloud_mid_pct: number | null;
  cloud_high_pct: number | null;
  temperature_c: number | null;
  humidity_pct: number | null;
  dew_point_c: number | null;
  dew_spread_c: number | null;
  dew_risk: boolean;
  wind_kmh: number | null;
  gusts_kmh: number | null;
  jet_stream_kmh?: number | null;
  visibility_km: number | null;
  rain_probability_pct: number | null;
  aerosol_optical_depth?: number | null;
  dust_ug_m3?: number | null;
}

export interface WeatherForecast {
  available: boolean;
  from_cache: boolean;
  rating_fr: string;
  mean_cloud_cover_pct: number | null;
  max_wind_kmh: number | null;
  max_gusts_kmh?: number | null;
  dew_risk_any: boolean;
  mean_jet_stream_kmh?: number | null;
  max_jet_stream_kmh?: number | null;
  seeing_hint_fr?: string | null;
  temp_min_c?: number | null;
  temp_max_c?: number | null;
  temp_delta_c?: number | null;
  temp_max_drop_per_hour_c?: number | null;
  focus_drift_risk?: boolean;
  mean_aod?: number | null;
  max_dust_ug_m3?: number | null;
  transparency_hint_fr?: string | null;
  message_fr: string | null;
  hours: WeatherHour[];
  clear_window_start_utc: string | null;
  clear_window_end_utc: string | null;
  /** Couverture nuageuse moyenne de la nuit selon chaque modèle météo comparé. */
  models: ModelCloud[];
  models_spread_pct: number | null;
  agreement_fr: string | null;
  /** Heure du téléchargement ; `stale` : prévision périmée servie hors ligne. */
  fetched_at_utc: string | null;
  stale: boolean;
}

export interface ModelCloud {
  model_id: string;
  label_fr: string;
  mean_cloud_cover_pct: number;
}

export interface WeekNight {
  night_date: string;
  night_bounds: NightBounds;
  moon_illumination_pct: number;
  moon_free_dark_minutes: number;
  category: NightCategory;
  mean_cloud_cover_pct: number | null;
  max_wind_kmh?: number | null;
  max_gusts_kmh?: number | null;
  rating_fr: string;
  clear_window_start_utc: string | null;
  clear_window_end_utc: string | null;
}

export interface WeekAhead {
  weather_available: boolean;
  fetched_at_utc: string | null;
  stale: boolean;
  best_night_date: string | null;
  nights: WeekNight[];
}

export interface ObservationLog {
  id: string;
  target_id: string;
  session_date: string;
  site_id: string | null;
  rig_id: string | null;
  filter_used: FilterCode;
  exposure_count: number;
  sub_exposure_sec: number;
  total_minutes: number;
  notes: string;
}

export interface ObservationProject {
  target_id: string;
  status: ProjectStatus;
  goal_hours: number;
  notes: string;
  total_minutes: number;
  progress_pct: number;
  minutes_by_filter: Record<string, number>;
  logs: ObservationLog[];
}

export interface JournalLogDraft {
  target_id: string;
  target_label?: string;
  session_date: string;
  site_id: string;
  rig_id: string;
  filter_used: FilterCode;
  duration_minutes?: number;
}

export type SeasonUrgency = "ending_this_month" | "ending_soon" | "in_season" | "off_season";

export interface ProjectSeasonAlert {
  target_id: string;
  common_name_fr: string;
  status: ProjectStatus;
  remaining_hours: number;
  urgency: SeasonUrgency;
  good_months: number[];
  best_month: number | null;
  next_good_month: number | null;
  message_fr: string;
}

export interface CollectionItem {
  target_id: string;
  label: string;
  common_name_fr: string;
  object_type: ObjectType;
  constellation: string;
  status: ProjectStatus | null;
  total_minutes: number;
  visible_tonight: boolean;
}

export interface ChallengeCollection {
  id: string;
  name_fr: string;
  description_fr: string;
  total_count: number;
  completed_count: number;
  in_progress_count: number;
  todo_count: number;
  progress_pct: number;
  visible_tonight_remaining_count: number;
  items: CollectionItem[];
}

export interface FitsHeaderInput {
  filename: string;
  header_text: string;
}

export interface FitsSessionCandidate {
  target_id: string;
  known_in_catalog: boolean;
  common_name_fr: string;
  session_date: string;
  filter_used: FilterCode;
  exposure_count: number;
  sub_exposure_sec: number;
  total_minutes: number;
  rig_id: string | null;
  instrument_hint: string;
  file_count: number;
  is_stacked: boolean;
}

export interface ParseFitsResponse {
  sessions: FitsSessionCandidate[];
  total_files: number;
  parsed_light_files: number;
  ignored_calibration: number;
  ignored_invalid: number;
  warnings_fr: string[];
}

export type UpdateCheckStatus = "up_to_date" | "update_available" | "offline" | "unconfigured";

export interface VersionInfo {
  current_version: string;
  local_commit: string | null;
  latest_version: string | null;
  remote_commit: string | null;
  commits_behind: number;
  commit_messages: string[];
  update_available: boolean;
  status: UpdateCheckStatus;
  repo_slug: string | null;
  release_url: string | null;
  message_fr: string;
  from_cache: boolean;
}

export interface UpdateApplyResult {
  success: boolean;
  old_version: string;
  new_version: string;
  steps: string[];
  restart_required: boolean;
  auto_restart: boolean;
  message_fr: string;
}

export interface TargetSeason {
  good_months: number[];
  best_month: number | null;
}

export interface GeocodeResult {
  name: string;
  region: string;
  country: string;
  latitude_deg: number;
  longitude_deg: number;
  elevation_m: number | null;
  timezone: string;
}

export type SkySurveyId = "dss2" | "panstarrs" | "legacy";

export interface TargetReferenceImage {
  target_id: string;
  available: boolean;
  image_url: string | null;
  original_url: string | null;
  page_url: string | null;
  title: string | null;
  author: string | null;
  license: string | null;
  license_url: string | null;
  width: number | null;
  height: number | null;
  recommended_fov_deg: number;
  recommended_survey: SkySurveyId;
  aladin_url: string;
  offline: boolean;
}

export interface CustomTarget {
  id: string;
  name: string;
  object_type: ObjectType;
  constellation: string;
  ra_deg: number;
  dec_deg: number;
  major_axis_arcmin: number;
  minor_axis_arcmin: number;
  position_angle_deg: number | null;
  magnitude: number | null;
  notes: string;
  created_at: string;
}

export interface CometElements {
  id: string;
  designation: string;
  name: string;
  perihelion_year: number;
  perihelion_month: number;
  perihelion_day: number;
  q_au: number;
  eccentricity: number;
  arg_perihelion_deg: number;
  asc_node_deg: number;
  inclination_deg: number;
  abs_mag: number;
  slope_param: number;
  updated_at: string;
}

export interface CometEphemeris {
  ra_deg: number;
  dec_deg: number;
  r_au: number;
  delta_au: number;
  elongation_deg: number;
  magnitude: number;
  motion_arcsec_min: number;
}

export interface CometTonightItem {
  comet: CometElements;
  ephemeris: CometEphemeris;
  target: Target;
  total_visible_minutes: number;
  max_altitude_deg: number;
  best_azimuth_deg: number | null;
  transit_utc: string | null;
}

export interface CometsNightResponse {
  total_stored: number;
  updated_at: string | null;
  items: CometTonightItem[];
}

export interface CometSyncResponse {
  imported_count: number;
  updated_at: string;
  message_fr: string;
}
