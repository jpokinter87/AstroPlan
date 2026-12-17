import { describe, expect, it } from "vitest";
import { EMPTY_RIG } from "../pages/RigsPage";
import type { Rig } from "../types/astro";
import {
  applyCameraPreset,
  applySmartPreset,
  applyTelescopePreset,
  NEW_RIG_NAME,
} from "./rigPresets";

const rig: Rig = { ...EMPTY_RIG, name: NEW_RIG_NAME };
const scope = {
  id: "redcat51",
  name: "RedCat 51",
  category: "refractor" as const,
  focal_length_mm: 250,
  aperture_mm: 51,
  reducer_factor: 1,
};

describe("rigPresets", () => {
  it("une optique nomme le rig neuf, mais garde un nom choisi", () => {
    expect(applyTelescopePreset(rig, scope)).toMatchObject({ name: "RedCat 51", focal_length_mm: 250 });
    expect(applyTelescopePreset({ ...rig, name: "Jardin" }, scope).name).toBe("Jardin");
  });

  it("une caméra ne touche qu'au capteur", () => {
    const out = applyCameraPreset(rig, {
      id: "asi2600",
      name: "ZWO ASI2600MM",
      sensor_width_mm: 23.5,
      sensor_height_mm: 15.7,
      pixel_size_um: 3.76,
      sensor_type: "MONO",
    });
    expect(out).toMatchObject({ camera_name: "ZWO ASI2600MM", sensor_type: "MONO", focal_length_mm: 400 });
  });

  it("un smartscope remplace tout l'instrument, sans réducteur", () => {
    const out = applySmartPreset({ ...rig, reducer_factor: 0.8 }, {
      id: "s50",
      name: "Seestar S50",
      focal_length_mm: 250,
      aperture_mm: 50,
      camera_name: "IMX462",
      sensor_width_mm: 5.6,
      sensor_height_mm: 3.2,
      pixel_size_um: 2.9,
      sensor_type: "OSC",
      allow_camera_rotation: false,
      owned_filters: ["UV_IR_CUT"],
    });
    expect(out).toMatchObject({
      name: "Seestar S50",
      category: "smart_telescope",
      reducer_factor: 1,
      allow_camera_rotation: false,
      owned_filters: ["UV_IR_CUT"],
    });
  });
});
