import { describe, expect, it } from "vitest";
import {
  altitudeDegToYFrac,
  azimuthForXFrac,
  buildHorizonPointsFromProfile,
  calibrateCylinderFocalFromReference,
  calibrateVerticalFovFromReference,
  computeNorthXFracFromLandmark,
  detectPanoramaOverlap,
  detectProjectionMode,
  workViewGeometry,
  detectSkyHorizon,
  initialVerticalCalibration,
  northXFracFromPoseHeading,
  parseGpanoXmp,
  simplifyHorizonRdp,
  xFracForAzimuth,
  yFracToAltitudeDeg,
} from "./panoramaHorizon";

describe("parseGpanoXmp & projection detection", () => {
  it("lit les balises XMP GPano en attributs et en éléments", () => {
    const sample =
      'junk<x:xmpmeta><rdf:Description GPano:PoseHeadingDegrees="180.0" ' +
      'GPano:FullPanoWidthPixels="4000" GPano:FullPanoHeightPixels="2000">' +
      "<GPano:CroppedAreaImageHeightPixels>2000</GPano:CroppedAreaImageHeightPixels>" +
      "</rdf:Description></x:xmpmeta>tail";
    const bytes = new Uint8Array([...sample].map((ch) => ch.charCodeAt(0)));
    const meta = parseGpanoXmp(bytes);
    expect(meta).toEqual({
      poseHeadingDeg: 180,
      fullPanoWidth: 4000,
      fullPanoHeight: 2000,
      croppedAreaWidth: null,
      croppedAreaHeight: 2000,
      croppedAreaLeft: null,
      croppedAreaTop: null,
    });
    expect(detectProjectionMode(4000, 2000, meta)).toBe("equirectangular");
  });

  it("distingue Photo Sphère 2:1 et panorama smartphone cylindrique sans XMP", () => {
    expect(detectProjectionMode(4096, 2048, null)).toBe("equirectangular");
    expect(detectProjectionMode(6000, 1200, null)).toBe("cylindrical");
  });

  it("déduit l'échelle verticale XMP d'un panorama smartphone partiel", () => {
    const cal = initialVerticalCalibration("cylindrical", 6000, 1000, {
      poseHeadingDeg: null,
      fullPanoWidth: 6000,
      fullPanoHeight: 3000,
      croppedAreaWidth: 6000,
      croppedAreaHeight: 1000,
      croppedAreaLeft: 0,
      croppedAreaTop: 1000, // centre exact (horizon à y=0.5)
    });
    expect(cal.verticalFovDeg).toBeCloseTo(60, 1);
    expect(cal.horizonYFrac).toBeCloseTo(0.5, 2);
  });
});

describe("panorama smartphone cylindrique (échelle déduite du tour complet)", () => {
  it("place les hauteurs selon la loi tangente de la projection cylindrique", () => {
    // 360° sur 360 px => focale du cylindre = 360 / 2π ≈ 57,3 px
    const cal = initialVerticalCalibration("cylindrical", 360, 200, null);
    expect(cal.cylinderFocalFrac).toBeCloseTo(360 / (2 * Math.PI) / 200, 6);
    const y45 = cal.horizonYFrac - 360 / (2 * Math.PI) / 200; // tan 45° = 1
    expect(yFracToAltitudeDeg(y45, cal)).toBeCloseTo(45, 4);
    expect(altitudeDegToYFrac(45, cal)).toBeCloseTo(y45, 6);
    expect(yFracToAltitudeDeg(cal.horizonYFrac, cal)).toBeCloseTo(0, 6);
  });

  it("recalibre la focale du cylindre à partir d'un point de hauteur connue", () => {
    // Horizon à 0.5, sommet à 45° cliqué à y = 0.1 => focale = 0.4 hauteur d'image
    const f = calibrateCylinderFocalFromReference(0.5, 0.1, 45);
    expect(f).toBeCloseTo(0.4, 6);
    const cal = { horizonYFrac: 0.5, verticalFovDeg: 0, cylinderFocalFrac: f! };
    expect(yFracToAltitudeDeg(0.1, cal)).toBeCloseTo(45, 4);
    expect(calibrateCylinderFocalFromReference(0.5, 0.6, 45)).toBeNull();
  });
});

describe("calibration azimutale et verticale", () => {
  it("convertit PoseHeadingDegrees et un repère cardinal en northXFrac", () => {
    // Centre sur le Sud (180°) => Nord au bord gauche (0.0)
    expect(northXFracFromPoseHeading(180)).toBeCloseTo(0, 6);
    // Centre sur le Nord (0°) => Nord au milieu (0.5)
    expect(northXFracFromPoseHeading(0)).toBeCloseTo(0.5, 6);

    // Si l'Est (90°) est cliqué à x = 0.5, le Nord (0°) est à x = 0.25
    const northX = computeNorthXFracFromLandmark(0.5, 90);
    expect(northX).toBeCloseTo(0.25, 6);
    expect(azimuthForXFrac(0.5, northX)).toBeCloseTo(90, 4);
    expect(azimuthForXFrac(0.75, northX)).toBeCloseTo(180, 4);
    expect(xFracForAzimuth(90, northX)).toBeCloseTo(0.5, 6);
  });

  it("calibre l'échelle verticale à partir d'un seul point de hauteur connue", () => {
    // Horizon à 0.55, sommet mesuré à 32° cliqué à y = 0.15 => dy = 0.40 => vfov = 80°
    const vfov = calibrateVerticalFovFromReference(0.55, 0.15, 32);
    expect(vfov).toBe(80);
    const cal = { horizonYFrac: 0.55, verticalFovDeg: vfov! };
    expect(yFracToAltitudeDeg(0.15, cal)).toBeCloseTo(32, 3);
    expect(yFracToAltitudeDeg(0.55, cal)).toBeCloseTo(0, 3);
    expect(altitudeDegToYFrac(32, cal)).toBeCloseTo(0.15, 3);
  });
});

describe("detectSkyHorizon & buildHorizonPointsFromProfile", () => {
  it("détecte un mur à 45° côté Sud sur une Photo Sphère synthétique ciel bleu", () => {
    const W = 360;
    const H = 180; // 1 px = 1° : y=90 => 0°, y=45 => +45°
    const rgba = new Uint8Array(W * H * 4);
    const clamped = new Uint8ClampedArray(rgba.buffer);

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        // Mur sombre entre azimut 150° et 210° montant jusqu'à y=45 (+45°)
        const isWall = x >= 150 && x <= 210 && y >= 45;
        const isGround = y >= 90;
        if (isWall || isGround) {
          clamped[idx] = 50;
          clamped[idx + 1] = 45;
          clamped[idx + 2] = 40;
          clamped[idx + 3] = 255;
        } else {
          // Ciel bleu lumineux
          clamped[idx] = 110;
          clamped[idx + 1] = 170;
          clamped[idx + 2] = 235;
          clamped[idx + 3] = 255;
        }
      }
    }

    const yFracs = detectSkyHorizon(clamped, W, H, {
      horizonYFrac: 0.5,
      sensitivity: 50,
      mode: "auto",
    });
    expect(yFracs).toHaveLength(W);
    // Nord (x=0) : dégagé => horizon 0° (yFrac ≈ 0.5)
    expect(yFracs[0]).toBeCloseTo(0.5, 2);
    // Sud (x=180) : mur à 45° => yFrac ≈ 0.25
    expect(yFracs[180]).toBeCloseTo(0.25, 2);

    const pts = buildHorizonPointsFromProfile(yFracs, {
      northXFrac: 0,
      calibration: { horizonYFrac: 0.5, verticalFovDeg: 180 },
      safetyMarginDeg: 2,
      simplifyEpsilonDeg: 1.5,
    });
    // Simplification drastique (bien en dessous de 360 points) tout en préservant le mur à ~47°
    expect(pts.length).toBeGreaterThanOrEqual(4);
    expect(pts.length).toBeLessThan(30);
    const southMax = Math.max(...pts.map((p) => p.altitude_deg));
    expect(southMax).toBeGreaterThanOrEqual(46);
    expect(southMax).toBeLessThanOrEqual(48);
  });

  it("détecte aussi un obstacle sous ciel couvert gris/blanc", () => {
    const W = 120;
    const H = 120;
    const clamped = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        const obstacle = y >= 40; // hauteur 1/3 du haut => +30° sur équirectangulaire
        clamped[idx] = obstacle ? 40 : 220;
        clamped[idx + 1] = obstacle ? 55 : 222;
        clamped[idx + 2] = obstacle ? 35 : 225;
        clamped[idx + 3] = 255;
      }
    }
    const yFracs = detectSkyHorizon(clamped, W, H, {
      horizonYFrac: 0.5,
      sensitivity: 50,
      mode: "overcast",
    });
    expect(yFracs[60]).toBeCloseTo(40 / 120, 2);
  });

  it("simplifie une droite horizontale en 2 extrémités via Douglas-Peucker", () => {
    const flat = Array.from({ length: 100 }, (_, i) => ({
      azimuth_deg: i,
      altitude_deg: 20,
    }));
    const simplified = simplifyHorizonRdp(flat, 1.5);
    expect(simplified).toEqual([
      { azimuth_deg: 0, altitude_deg: 20 },
      { azimuth_deg: 99, altitude_deg: 20 },
    ]);
  });
});

describe("detectPanoramaOverlap", () => {
  // Pseudo-aléatoire déterministe pour des textures reproductibles
  const rand = (seed: number) => {
    let s = seed;
    return () => {
      s = (s * 1103515245 + 12345) % 2147483648;
      return s / 2147483648;
    };
  };
  const texture = (W: number, H: number, colorAt: (x: number, y: number) => number) => {
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const v = colorAt(x, y);
        const idx = (y * W + x) * 4;
        rgba[idx] = v;
        rgba[idx + 1] = v;
        rgba[idx + 2] = v;
        rgba[idx + 3] = 255;
      }
    }
    return rgba;
  };

  it("retrouve la période d'un panorama qui boucle au-delà de 360°", () => {
    const W = 400;
    const H = 60;
    const P = 340; // 360° = 340 px : les 60 dernières colonnes répètent les 60 premières
    const r = rand(7);
    const base = Array.from({ length: P * H }, () => Math.round(r() * 255));
    const rgba = texture(W, H, (x, y) => base[y * P + (x % P)]);
    const frac = detectPanoramaOverlap(rgba, W, H);
    expect(frac).not.toBeNull();
    expect(Math.abs((frac as number) * W - P)).toBeLessThanOrEqual(1);
  });

  it("ne recadre pas un panorama sans recouvrement", () => {
    const W = 400;
    const H = 60;
    const r = rand(11);
    const base = Array.from({ length: W * H }, () => Math.round(r() * 255));
    expect(detectPanoramaOverlap(texture(W, H, (x, y) => base[y * W + x]), W, H)).toBeNull();
  });

  it("ne recadre pas une image uniforme", () => {
    expect(detectPanoramaOverlap(texture(400, 60, () => 128), 400, 60)).toBeNull();
  });
});

describe("workViewGeometry (audit m3)", () => {
  it("garde la focale 360° de la photo même quand la hauteur de travail est bornée", () => {
    const g = workViewGeometry(12000, 1000, { left: 0, right: 1 });
    expect(g.workHeight).toBe(80); // 720 × 1000 / 12000 = 60 → borné à 80
    expect(g.cylinderFocalFrac360).toBeCloseTo(12000 / (2 * Math.PI * 1000), 3); // ≈ 1,910
  });

  it("ne compte que la portion recadrée qui couvre 360°", () => {
    const g = workViewGeometry(15000, 1000, { left: 0.1, right: 0.9 });
    expect(g.cylinderFocalFrac360).toBeCloseTo(12000 / (2 * Math.PI * 1000), 3);
  });

  it("ne change rien pour un panorama dont la hauteur n'est pas bornée", () => {
    const g = workViewGeometry(8000, 1600, { left: 0, right: 1 });
    expect(g.workHeight).toBe(144);
    expect(g.cylinderFocalFrac360).toBeCloseTo(8000 / (2 * Math.PI * 1600), 3);
  });
});
