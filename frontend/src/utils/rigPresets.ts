import type { PresetsResponse, Rig } from "../types/astro";

type TelescopePreset = PresetsResponse["telescopes"][number];
type CameraPreset = PresetsResponse["cameras"][number];
type SmartPreset = PresetsResponse["smart_telescopes"][number];

/** Nom donné à un rig en création, remplacé par le nom de la première optique choisie. */
export const NEW_RIG_NAME = "Nouveau rig";

export function applyTelescopePreset(rig: Rig, p: TelescopePreset): Rig {
  return {
    ...rig,
    category: p.category,
    focal_length_mm: p.focal_length_mm,
    aperture_mm: p.aperture_mm,
    reducer_factor: p.reducer_factor,
    name: rig.name === NEW_RIG_NAME ? p.name : rig.name,
  };
}

export function applyCameraPreset(rig: Rig, p: CameraPreset): Rig {
  return {
    ...rig,
    camera_name: p.name,
    sensor_width_mm: p.sensor_width_mm,
    sensor_height_mm: p.sensor_height_mm,
    pixel_size_um: p.pixel_size_um,
    sensor_type: p.sensor_type,
  };
}

export function applySmartPreset(rig: Rig, p: SmartPreset): Rig {
  return {
    ...rig,
    name: p.name,
    category: "smart_telescope",
    focal_length_mm: p.focal_length_mm,
    aperture_mm: p.aperture_mm,
    reducer_factor: 1.0,
    camera_name: p.camera_name,
    sensor_width_mm: p.sensor_width_mm,
    sensor_height_mm: p.sensor_height_mm,
    pixel_size_um: p.pixel_size_um,
    sensor_type: p.sensor_type,
    allow_camera_rotation: p.allow_camera_rotation,
    owned_filters: p.owned_filters,
  };
}
