import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type PointerEvent } from "react";
import type { HorizonPoint } from "../types/astro";
import { formatCardinal } from "../utils/format";
import {
  altitudeDegToYFrac,
  azimuthForXFrac,
  buildHorizonPointsFromProfile,
  calibrateCylinderFocalFromReference,
  calibrateVerticalFovFromReference,
  computeNorthXFracFromLandmark,
  detectPanoramaOverlap,
  detectProjectionMode,
  detectSkyHorizon,
  initialVerticalCalibration,
  northXFracFromPoseHeading,
  parseGpanoXmp,
  WORK_WIDTH,
  workViewGeometry,
  xFracForAzimuth,
  yFracToAltitudeDeg,
  type GpanoMetadata,
  type ProjectionMode,
  type SkyDetectionMode,
  type VerticalCalibration,
} from "../utils/panoramaHorizon";

type InteractionTool = "retouch" | "landmark" | "horizon" | "refHeight" | "trim";

const CARDINAL_TICKS: Array<[number, string]> = [
  [0, "N"],
  [45, "NE"],
  [90, "E"],
  [135, "SE"],
  [180, "S"],
  [225, "SO"],
  [270, "O"],
  [315, "NO"],
];

interface PanoramaSource {
  fileName: string;
  previewUrl: string;
  img: HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
  xmp: GpanoMetadata | null;
}

/** Portion horizontale de la photo (fractions 0..1) qui couvre exactement 360°. */
interface Trim {
  left: number;
  right: number;
}

const NO_TRIM: Trim = { left: 0, right: 1 };

interface LoadedPanorama extends PanoramaSource {
  workWidth: number;
  workHeight: number;
  /** Focale (fraction de hauteur) si la portion recadrée couvre 360°. */
  cylinderFocalFrac360: number;
  rgba: Uint8ClampedArray;
}

/** Rééchantillonne la portion `trim` de la photo en image de travail (largeur WORK_WIDTH). */
function buildWorkView(source: PanoramaSource, trim: Trim): LoadedPanorama {
  const { sx, sw, workWidth: workW, workHeight: workH, cylinderFocalFrac360 } = workViewGeometry(
    source.naturalWidth,
    source.naturalHeight,
    trim,
  );
  const canvas = document.createElement("canvas");
  canvas.width = workW;
  canvas.height = workH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Contexte canvas 2D indisponible dans ce navigateur.");
  ctx.drawImage(source.img, sx, 0, sw, source.naturalHeight, 0, 0, workW, workH);
  const rgba = ctx.getImageData(0, 0, workW, workH).data;
  return { ...source, workWidth: workW, workHeight: workH, cylinderFocalFrac360, rgba };
}

interface PanoramaHorizonModalProps {
  onApply: (points: HorizonPoint[], sourceSummary: string) => void;
  onClose: () => void;
}

export function PanoramaHorizonModal({ onApply, onClose }: PanoramaHorizonModalProps) {
  const [source, setSource] = useState<PanoramaSource | null>(null);
  const [trim, setTrim] = useState<Trim>(NO_TRIM);
  const [autoTrim, setAutoTrim] = useState<Trim | null>(null);
  const pano = useMemo(() => (source ? buildWorkView(source, trim) : null), [source, trim]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dragOverFile, setDragOverFile] = useState(false);

  const [mode, setMode] = useState<ProjectionMode>("equirectangular");
  const [calibration, setCalibration] = useState<VerticalCalibration>({
    horizonYFrac: 0.5,
    verticalFovDeg: 180,
  });
  const [northXFrac, setNorthXFrac] = useState(0);

  const [skyMode, setSkyMode] = useState<SkyDetectionMode>("auto");
  const [sensitivity, setSensitivity] = useState(50);
  const [safetyMarginDeg, setSafetyMarginDeg] = useState(2);
  const [simplifyEpsilonDeg, setSimplifyEpsilonDeg] = useState(1.5);

  const [tool, setTool] = useState<InteractionTool>("retouch");
  const [landmarkAzDeg, setLandmarkAzDeg] = useState(0);
  const [refHeightDeg, setRefHeightDeg] = useState(35);
  const [refMarker, setRefMarker] = useState<{ xFrac: number; yFrac: number } | null>(null);

  const [yFracs, setYFracs] = useState<number[]>([]);
  const [manualEdited, setManualEdited] = useState(false);
  const [hoverPos, setHoverPos] = useState<{ xFrac: number; yFrac: number } | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const paintingRef = useRef<{ active: boolean; lastCol: number | null }>({
    active: false,
    lastCol: null,
  });
  const trimDragRef = useRef<keyof Trim | null>(null);

  // Libérer l'objectURL à la fermeture / remplacement
  useEffect(() => {
    const url = source?.previewUrl;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [source?.previewUrl]);

  // Fermeture par Échap
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const runDetection = (
    loaded: LoadedPanorama,
    horizonYFrac: number,
    sens: number,
    sMode: SkyDetectionMode,
  ) => {
    const detected = detectSkyHorizon(loaded.rgba, loaded.workWidth, loaded.workHeight, {
      horizonYFrac,
      sensitivity: sens,
      mode: sMode,
    });
    setYFracs(detected);
    setManualEdited(false);
  };

  // Relancer automatiquement la détection lorsque les paramètres changent (sauf si l'utilisateur retouche)
  useEffect(() => {
    if (!pano || manualEdited) return;
    const detected = detectSkyHorizon(pano.rgba, pano.workWidth, pano.workHeight, {
      horizonYFrac: calibration.horizonYFrac,
      sensitivity,
      mode: skyMode,
    });
    setYFracs(detected);
  }, [pano, calibration.horizonYFrac, sensitivity, skyMode, manualEdited]);

  const loadFile = async (file: File) => {
    setLoadError(null);
    if (!file.type.startsWith("image/")) {
      setLoadError("Veuillez sélectionner une image panoramique (JPEG, PNG ou WebP).");
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const xmp = parseGpanoXmp(new Uint8Array(buf));
      const previewUrl = URL.createObjectURL(file);

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Impossible de décoder cette image."));
        el.src = previewUrl;
      });

      const nextSource: PanoramaSource = {
        fileName: file.name,
        previewUrl,
        img,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        xmp,
      };
      const fullView = buildWorkView(nextSource, NO_TRIM);

      const detectedMode = detectProjectionMode(img.naturalWidth, img.naturalHeight, xmp);
      const initCal = initialVerticalCalibration(
        detectedMode,
        img.naturalWidth,
        img.naturalHeight,
        xmp,
      );
      const initNorth =
        xmp?.poseHeadingDeg !== null && xmp?.poseHeadingDeg !== undefined
          ? northXFracFromPoseHeading(xmp.poseHeadingDeg)
          : 0;

      // Panorama smartphone qui boucle au-delà de 360° : on garde le milieu de la zone dupliquée
      const periodFrac =
        detectedMode === "cylindrical"
          ? detectPanoramaOverlap(fullView.rgba, fullView.workWidth, fullView.workHeight)
          : null;
      const detectedTrim =
        periodFrac !== null ? { left: (1 - periodFrac) / 2, right: (1 + periodFrac) / 2 } : null;

      setSource(nextSource);
      setTrim(detectedTrim ?? NO_TRIM);
      setAutoTrim(detectedTrim);
      setMode(detectedMode);
      setCalibration(initCal);
      setNorthXFrac(initNorth);
      setRefMarker(null);
      setTool("retouch");
      setManualEdited(false);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Erreur lors du chargement de la photo.");
    }
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) void loadFile(f);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOverFile(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void loadFile(f);
  };

  const handleChangeMode = (nextMode: ProjectionMode) => {
    setMode(nextMode);
    if (!pano) return;
    const nextCal = initialVerticalCalibration(
      nextMode,
      (trim.right - trim.left) * pano.naturalWidth,
      pano.naturalHeight,
      pano.xmp,
    );
    setCalibration(nextCal);
    setRefMarker(null);
    if (nextMode === "equirectangular" && (tool === "horizon" || tool === "refHeight")) {
      setTool("retouch");
    }
    setManualEdited(false);
  };

  // Un recadrage change la correspondance colonnes/azimuts : retouches et repère hauteur à refaire
  const changeTrim = (next: Trim) => {
    setTrim(next);
    setRefMarker(null);
    setManualEdited(false);
  };

  const moveTrimEdge = (edge: keyof Trim, xFrac: number) => {
    const minSpan = 0.5;
    const next =
      edge === "left"
        ? { ...trim, left: Math.max(0, Math.min(trim.right - minSpan, xFrac)) }
        : { ...trim, right: Math.min(1, Math.max(trim.left + minSpan, xFrac)) };
    changeTrim(next);
  };

  const getPointerFracs = (e: PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const xFrac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const yFrac = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { xFrac, yFrac };
  };

  const paintColumn = (xFrac: number, yFrac: number, prevCol: number | null): number => {
    if (!pano) return 0;
    const n = pano.workWidth;
    const col = Math.max(0, Math.min(n - 1, Math.round(xFrac * (n - 1))));
    const clampedY = Math.max(0, Math.min(calibration.horizonYFrac, yFrac));
    setYFracs((prev) => {
      if (prev.length !== n) return prev;
      const next = [...prev];
      if (prevCol === null || Math.abs(col - prevCol) > n / 2) {
        next[col] = clampedY;
      } else {
        const c0 = Math.min(prevCol, col);
        const c1 = Math.max(prevCol, col);
        const y0 = prevCol <= col ? prev[prevCol] : clampedY;
        const y1 = prevCol <= col ? clampedY : prev[prevCol];
        const span = Math.max(1, c1 - c0);
        for (let c = c0; c <= c1; c++) {
          next[c] = y0 + ((c - c0) / span) * (y1 - y0);
        }
      }
      return next;
    });
    setManualEdited(true);
    return col;
  };

  const handleSvgPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (!pano || e.button !== 0) return;
    const pos = getPointerFracs(e);
    if (!pos) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === "trim") {
      const edge: keyof Trim =
        Math.abs(pos.xFrac - trim.left) <= Math.abs(pos.xFrac - trim.right) ? "left" : "right";
      trimDragRef.current = edge;
      moveTrimEdge(edge, pos.xFrac);
      return;
    }
    if (tool === "landmark") {
      setNorthXFrac(computeNorthXFracFromLandmark(pos.xFrac, landmarkAzDeg));
      return;
    }
    if (tool === "horizon" && mode === "cylindrical") {
      const clampedH = Math.max(0.15, Math.min(0.95, pos.yFrac));
      setCalibration((prev) => ({ ...prev, horizonYFrac: clampedH }));
      paintingRef.current = { active: true, lastCol: null };
      return;
    }
    if (tool === "refHeight" && mode === "cylindrical") {
      if (calibration.cylinderFocalFrac) {
        const nextFocal = calibrateCylinderFocalFromReference(
          calibration.horizonYFrac,
          pos.yFrac,
          refHeightDeg,
        );
        if (nextFocal !== null) {
          setCalibration((prev) => ({ ...prev, cylinderFocalFrac: nextFocal }));
          setRefMarker(pos);
        }
        return;
      }
      const nextVfov = calibrateVerticalFovFromReference(
        calibration.horizonYFrac,
        pos.yFrac,
        refHeightDeg,
      );
      if (nextVfov !== null) {
        setCalibration((prev) => ({ ...prev, verticalFovDeg: nextVfov }));
        setRefMarker(pos);
      }
      return;
    }
    if (tool === "retouch") {
      const col = paintColumn(pos.xFrac, pos.yFrac, null);
      paintingRef.current = { active: true, lastCol: col };
    }
  };

  const handleSvgPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const pos = getPointerFracs(e);
    setHoverPos(pos);
    if (pos && tool === "trim" && trimDragRef.current) {
      moveTrimEdge(trimDragRef.current, pos.xFrac);
      return;
    }
    if (!pos || !paintingRef.current.active) return;
    if (tool === "retouch") {
      const col = paintColumn(pos.xFrac, pos.yFrac, paintingRef.current.lastCol);
      paintingRef.current.lastCol = col;
    } else if (tool === "horizon" && mode === "cylindrical") {
      setCalibration((prev) => ({
        ...prev,
        horizonYFrac: Math.max(0.15, Math.min(0.95, pos.yFrac)),
      }));
    }
  };

  const handleSvgPointerUp = (e: PointerEvent<SVGSVGElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    paintingRef.current = { active: false, lastCol: null };
    trimDragRef.current = null;
  };

  // Panorama cylindrique : la largeur (recadrée) couvre 360°, ce qui fixe l'échelle verticale,
  // sauf si l'utilisateur l'a calibrée sur un point de hauteur connue.
  const cal = useMemo<VerticalCalibration>(
    () =>
      calibration.cylinderFocalFrac && !refMarker && pano
        ? {
            ...calibration,
            cylinderFocalFrac: pano.cylinderFocalFrac360,
          }
        : calibration,
    [calibration, refMarker, pano],
  );
  const topAltDeg = yFracToAltitudeDeg(0, cal);
  const vfovDeg = topAltDeg - yFracToAltitudeDeg(1, cal);
  // Colonnes où l'obstacle touche le bord haut : sa hauteur réelle dépasse le cadre
  const clippedDeg = pano
    ? Math.round((yFracs.filter((y) => y * pano.workHeight < 1).length * 360) / pano.workWidth)
    : 0;

  const generatedPoints = useMemo(
    () =>
      buildHorizonPointsFromProfile(yFracs, {
        northXFrac,
        calibration: cal,
        safetyMarginDeg,
        simplifyEpsilonDeg,
      }),
    [yFracs, northXFrac, cal, safetyMarginDeg, simplifyEpsilonDeg],
  );

  const stats = useMemo(() => {
    if (generatedPoints.length === 0) return { max: 0, mean: 0 };
    const max = Math.max(...generatedPoints.map((p) => p.altitude_deg));
    const mean =
      generatedPoints.reduce((acc, p) => acc + p.altitude_deg, 0) / generatedPoints.length;
    return { max, mean };
  }, [generatedPoints]);

  const svgH = pano?.workHeight ?? 360;
  const svgW = pano?.workWidth ?? WORK_WIDTH;

  const overlayPaths = useMemo(() => {
    if (!pano || yFracs.length < 2) return null;
    const pts: string[] = [];
    for (let x = 0; x < yFracs.length; x += 2) {
      const y = yFracs[x] * svgH;
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    const lastX = yFracs.length - 1;
    pts.push(`${lastX.toFixed(1)},${(yFracs[lastX] * svgH).toFixed(1)}`);
    return {
      line: pts.join(" "),
      fill: `M 0,${svgH} L ${pts.join(" L ")} L ${svgW},${svgH} Z`,
    };
  }, [pano, yFracs, svgW, svgH]);

  const northDeg = Math.round(((1 - northXFrac) * 360) % 360);

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-box pano-modal-box col" onClick={(e) => e.stopPropagation()}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h3 className="card-title">Extraire l'horizon depuis un panorama 360°</h3>
            <div className="muted" style={{ fontSize: "0.78rem" }}>
              Traitement 100 % local dans votre navigateur — aucune photo envoyée ni stockée sur disque.
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Fermer
          </button>
        </div>

        {/* Mini-guide terrain dépliable */}
        <details className="pano-guide">
          <summary>Conseils terrain : comment prendre un bon panorama 360° de jour</summary>
          <ul>
            <li>
              <strong>Position</strong> : placez-vous exactement à l'emplacement du trépied, à hauteur du tube optique.
            </li>
            <li>
              <strong>Format idéal — Photo Sphère 360°×180°</strong> : avec une appli Photo Sphère (Google Street View / GCam / caméra 360°), l'échelle verticale (`−90°` à `+90°`) est exacte au degré près — il suffit d'indiquer où est le Nord.
            </li>
            <li>
              <strong>Alternative — Panorama smartphone 360°</strong> : faites un tour complet bien à l'horizontale en mode Panorama (1× ou ultra grand-angle 0,5×). Vous placerez ensuite la ligne d'horizon `0°` ; l'échelle verticale est calculée automatiquement (affinable par 1 point mesuré au clinomètre).
            </li>
            <li>
              <strong>Photo originale</strong> : importez le fichier sorti de l'appareil (câble, Google Photos en
              « qualité d'origine », partage de fichier). WhatsApp, Messenger ou un e-mail « réduit »
              recompressent l'image et effacent ses métadonnées (projection, échelle, orientation).
            </li>
            <li>
              <strong>Météo de prise de vue</strong> : un ciel bleu dégagé ou uniformément couvert offre le contraste le plus propre pour la détection automatique ; tout défaut local (mur blanc, nuage) se corrige en un coup de souris.
            </li>
          </ul>
        </details>

        {loadError && <div className="alert alert-danger">{loadError}</div>}

        {!pano ? (
          <div
            className={`pano-dropzone${dragOverFile ? " drag-over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverFile(true);
            }}
            onDragLeave={() => setDragOverFile(false)}
            onDrop={handleDrop}
          >
            <p style={{ margin: 0, fontWeight: 600 }}>
              Déposez votre photo panoramique 360° ici
            </p>
            <p className="muted" style={{ margin: "0.25rem 0 0.85rem" }}>
              JPEG, PNG ou WebP · Photo Sphère 360°×180° (métadonnées XMP GPano lues automatiquement) ou Panorama smartphone
              <br />
              Utilisez la photo originale, pas une copie passée par WhatsApp ou une messagerie : elles
              recompressent l'image et effacent ses métadonnées.
            </p>
            <label className="btn btn-primary" style={{ cursor: "pointer" }}>
              Choisir une photo 360°
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                style={{ display: "none" }}
                onChange={handleFileInput}
              />
            </label>
          </div>
        ) : (
          <>
            {/* Barre d'outils d'interaction directe sur la photo */}
            <div className="row" style={{ justifyContent: "space-between", gap: "0.5rem" }}>
              <div className="segmented">
                <button
                  type="button"
                  className={tool === "retouch" ? "active" : ""}
                  onClick={() => setTool("retouch")}
                  title="Cliquer-glisser directement sur la photo pour corriger localement la limite ciel/obstacles"
                >
                  Retoucher la courbe
                </button>
                <button
                  type="button"
                  className={tool === "landmark" ? "active" : ""}
                  onClick={() => setTool("landmark")}
                  title="Cliquer sur un repère visible de la photo pour caler le Nord (ou S / E / O)"
                >
                  Caler un repère cardinal
                </button>
                <button
                  type="button"
                  className={tool === "trim" ? "active" : ""}
                  onClick={() => setTool("trim")}
                  title="Rogner les bords quand le panorama fait plus d'un tour (même décor au début et à la fin)"
                >
                  Recadrer 360°
                </button>
                {mode === "cylindrical" && (
                  <>
                    <button
                      type="button"
                      className={tool === "horizon" ? "active" : ""}
                      onClick={() => setTool("horizon")}
                      title="Déplacer la ligne d'horizon 0° au niveau des yeux / trépied"
                    >
                      Ligne horizon 0°
                    </button>
                    <button
                      type="button"
                      className={tool === "refHeight" ? "active" : ""}
                      onClick={() => setTool("refHeight")}
                      title="Cliquer sur un sommet dont vous connaissez la hauteur en degrés"
                    >
                      Point hauteur connue
                    </button>
                  </>
                )}
              </div>

              <div className="row" style={{ gap: "0.4rem" }}>
                {pano.xmp && (
                  <span className="badge badge-success" title="Métadonnées Photo Sphère GPano détectées dans l'image">
                    XMP GPano lu
                  </span>
                )}
                <label className="btn btn-sm" style={{ cursor: "pointer" }}>
                  Changer de photo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    style={{ display: "none" }}
                    onChange={handleFileInput}
                  />
                </label>
              </div>
            </div>

            {/* Sous-barre contextuelle selon l'outil actif */}
            {tool === "landmark" && (
              <div className="row pano-tool-bar">
                <span className="muted">Direction du repère que vous allez cliquer sur la photo :</span>
                <div className="segmented">
                  {[
                    [0, "Nord (0°)"],
                    [90, "Est (90°)"],
                    [180, "Sud (180°)"],
                    [270, "Ouest (270°)"],
                  ].map(([az, lbl]) => (
                    <button
                      key={String(az)}
                      type="button"
                      className={landmarkAzDeg === az ? "active" : ""}
                      onClick={() => setLandmarkAzDeg(Number(az))}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <label className="row" style={{ gap: "0.3rem", fontSize: "0.8rem" }}>
                  <span className="muted">ou azimut :</span>
                  <input
                    type="number"
                    min={0}
                    max={359}
                    value={landmarkAzDeg}
                    onChange={(e) =>
                      setLandmarkAzDeg(((Number(e.target.value) || 0) % 360 + 360) % 360)
                    }
                    style={{ width: 68, minHeight: 30, padding: "0.2rem 0.4rem" }}
                  />
                  <span>°</span>
                </label>
              </div>
            )}

            {autoTrim && tool !== "trim" && trim.left === autoTrim.left && trim.right === autoTrim.right && (
              <div className="row pano-tool-bar">
                <span className="muted">
                  Panorama de plus de 360° détecté : {Math.round((1 - (trim.right - trim.left)) * 100)} % de
                  la largeur (décor en double) retirés automatiquement.
                </span>
                <button type="button" className="btn btn-sm" onClick={() => setTool("trim")}>
                  Vérifier / ajuster
                </button>
              </div>
            )}

            {tool === "trim" && (
              <div className="row pano-tool-bar">
                <span className="muted">
                  Faites glisser les bords sur la photo : la partie claire doit couvrir exactement un tour,
                  sans décor en double.
                </span>
                {autoTrim && (
                  <button type="button" className="btn btn-sm" onClick={() => changeTrim(autoTrim)}>
                    Recadrage auto
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={() => changeTrim(NO_TRIM)}>
                  Photo entière
                </button>
                <span className="badge mono">
                  {Math.round((1 - (trim.right - trim.left)) * 100)} % retirés
                </span>
              </div>
            )}

            {tool === "refHeight" && mode === "cylindrical" && (
              <div className="row pano-tool-bar">
                <span className="muted">
                  Indiquez la hauteur mesurée d'un sommet visible (toit, arbre), puis cliquez dessus dans la photo :
                </span>
                <input
                  type="number"
                  min={5}
                  max={85}
                  value={refHeightDeg}
                  onChange={(e) =>
                    setRefHeightDeg(Math.max(5, Math.min(85, Number(e.target.value) || 30)))
                  }
                  style={{ width: 68, minHeight: 30, padding: "0.2rem 0.4rem" }}
                />
                <span>°</span>
                {refMarker && (
                  <span className="badge badge-success mono">
                    Calibré : champ vertical {vfovDeg.toFixed(0)}°
                  </span>
                )}
              </div>
            )}

            {/* Canevas panoramique interactif */}
            {tool === "trim" ? (
              <div className="pano-canvas-wrap">
                <img
                  src={pano.previewUrl}
                  alt={pano.fileName}
                  draggable={false}
                  className="pano-bg-img"
                />
                <svg
                  ref={svgRef}
                  viewBox="0 0 1000 100"
                  preserveAspectRatio="none"
                  className="pano-overlay tool-trim"
                  onPointerDown={handleSvgPointerDown}
                  onPointerMove={handleSvgPointerMove}
                  onPointerUp={handleSvgPointerUp}
                  onPointerCancel={handleSvgPointerUp}
                >
                  <rect x={0} y={0} width={trim.left * 1000} height={100} fill="rgba(5, 6, 8, 0.72)" />
                  <rect
                    x={trim.right * 1000}
                    y={0}
                    width={(1 - trim.right) * 1000}
                    height={100}
                    fill="rgba(5, 6, 8, 0.72)"
                  />
                  {[trim.left, trim.right].map((f, i) => (
                    <line
                      key={i}
                      x1={f * 1000}
                      y1={0}
                      x2={f * 1000}
                      y2={100}
                      stroke="#f59e0b"
                      strokeWidth={3}
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </svg>
              </div>
            ) : (
              <div
                className="pano-canvas-wrap"
                style={{ aspectRatio: `${(trim.right - trim.left) * pano.naturalWidth} / ${pano.naturalHeight}` }}
              >
                <img
                  src={pano.previewUrl}
                  alt={pano.fileName}
                  draggable={false}
                  className="pano-bg-img"
                  style={{
                    position: "absolute",
                    top: 0,
                    height: "100%",
                    maxHeight: "none",
                    width: `${100 / (trim.right - trim.left)}%`,
                    left: `${(-100 * trim.left) / (trim.right - trim.left)}%`,
                  }}
                />
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  preserveAspectRatio="none"
                  className={`pano-overlay tool-${tool}`}
                  onPointerDown={handleSvgPointerDown}
                  onPointerMove={handleSvgPointerMove}
                  onPointerUp={handleSvgPointerUp}
                  onPointerCancel={handleSvgPointerUp}
                  onPointerLeave={() => setHoverPos(null)}
                >
                  {/* Zone masquée détectée */}
                  {overlayPaths && (
                    <path d={overlayPaths.fill} fill="rgba(10, 12, 16, 0.48)" />
                  )}

                  {/* Repères d'altitude (+30°, +60°, et ligne d'horizon 0°) */}
                  {[0, 30, 60].map((alt) => {
                    const yFrac = altitudeDegToYFrac(alt, cal);
                    if (yFrac < 0.02 || yFrac > 0.98) return null;
                    const y = yFrac * svgH;
                    return (
                      <g key={alt}>
                        <line
                          x1={0}
                          y1={y}
                          x2={svgW}
                          y2={y}
                          stroke={alt === 0 ? "#f59e0b" : "rgba(255,255,255,0.35)"}
                          strokeWidth={alt === 0 ? 1.8 : 0.9}
                          strokeDasharray={alt === 0 ? "6 4" : "3 4"}
                        />
                        <text
                          x={6}
                          y={Math.max(12, y - 4)}
                          fill={alt === 0 ? "#fbbf24" : "rgba(255,255,255,0.8)"}
                          fontSize={10.5}
                          fontWeight={700}
                          className="mono"
                        >
                          {alt === 0 ? "0° (horizon)" : `+${alt}°`}
                        </text>
                      </g>
                    );
                  })}

                  {/* Repères cardinaux (N, NE, E, SE, S, SO, O, NO) */}
                  {CARDINAL_TICKS.map(([az, label]) => {
                    const x = xFracForAzimuth(az, northXFrac) * svgW;
                    const isMain = az % 90 === 0;
                    return (
                      <g key={az}>
                        <line
                          x1={x}
                          y1={0}
                          x2={x}
                          y2={svgH}
                          stroke={az === 0 ? "#38bdf8" : "rgba(255,255,255,0.28)"}
                          strokeWidth={az === 0 ? 1.8 : isMain ? 1.1 : 0.7}
                          strokeDasharray={az === 0 ? undefined : "3 4"}
                        />
                        <rect
                          x={Math.max(2, Math.min(svgW - 26, x - 12))}
                          y={4}
                          width={24}
                          height={16}
                          rx={4}
                          fill={az === 0 ? "rgba(14, 116, 144, 0.9)" : "rgba(15, 23, 42, 0.72)"}
                        />
                        <text
                          x={Math.max(14, Math.min(svgW - 14, x))}
                          y={15}
                          textAnchor="middle"
                          fill="#fff"
                          fontSize={10}
                          fontWeight={700}
                          className="mono"
                        >
                          {label}
                        </text>
                      </g>
                    );
                  })}

                  {/* Courbe d'horizon détectée / retouchée */}
                  {overlayPaths && (
                    <polyline
                      points={overlayPaths.line}
                      fill="none"
                      stroke="#4ade80"
                      strokeWidth={2.2}
                    />
                  )}

                  {/* Marqueur du point de référence hauteur connue */}
                  {refMarker && mode === "cylindrical" && (
                    <g>
                      <circle
                        cx={refMarker.xFrac * svgW}
                        cy={refMarker.yFrac * svgH}
                        r={5}
                        fill="#f59e0b"
                        stroke="#fff"
                        strokeWidth={1.5}
                      />
                    </g>
                  )}
                </svg>

                {hoverPos && (
                  <div className="pano-readout mono">
                    {(() => {
                      const az = azimuthForXFrac(hoverPos.xFrac, northXFrac);
                      const alt = yFracToAltitudeDeg(hoverPos.yFrac, cal);
                      return `Azimut : ${formatCardinal(az)} ${Math.round(az)}° · Hauteur : ${alt >= 0 ? "+" : ""}${alt.toFixed(0)}°`;
                    })()}
                  </div>
                )}
              </div>
            )}

            {tool !== "trim" && clippedDeg >= 2 && (
              <div className="row pano-tool-bar">
                <span>
                  ⚠ Sur environ {clippedDeg}° d'azimut, les obstacles touchent le haut de la photo
                  (+{topAltDeg.toFixed(0)}°) : leur hauteur réelle est plus grande que celle du profil.
                  Rehaussez ces secteurs dans le masque d'occultation après application (mesure au
                  clinomètre ou à l'appli boussole/inclinomètre du téléphone).
                </span>
              </div>
            )}

            {/* Panneau de réglages */}
            <div className="grid-3" style={{ gap: "0.7rem" }}>
              <div className="stat-box col" style={{ gap: "0.4rem" }}>
                <div className="stat-label">1. Projection & Orientation</div>
                <div className="segmented">
                  <button
                    type="button"
                    className={mode === "equirectangular" ? "active" : ""}
                    onClick={() => handleChangeMode("equirectangular")}
                  >
                    Photo Sphère 360°×180°
                  </button>
                  <button
                    type="button"
                    className={mode === "cylindrical" ? "active" : ""}
                    onClick={() => handleChangeMode("cylindrical")}
                  >
                    Panorama smartphone
                  </button>
                </div>
                <label className="field">
                  Décalage Nord ({northDeg}°)
                  <input
                    type="range"
                    min={0}
                    max={359}
                    value={northDeg}
                    onChange={(e) => {
                      const deg = Number(e.target.value);
                      setNorthXFrac(((1 - deg / 360) % 1 + 1) % 1);
                    }}
                  />
                </label>
                {mode === "cylindrical" && (
                  <>
                    <div className="muted" style={{ fontSize: "0.78rem" }}>
                      Champ vertical {vfovDeg.toFixed(0)}° · haut de la photo +{topAltDeg.toFixed(0)}°
                      <br />
                      {refMarker
                        ? "Calibré sur le point de hauteur connue."
                        : calibration.cylinderFocalFrac
                          ? "Déduit du tour complet (360°) : aucun réglage d'objectif nécessaire."
                          : "Lu dans les métadonnées XMP."}
                    </div>
                    <label className="field">
                      Ligne horizon 0° ({Math.round(calibration.horizonYFrac * 100)} %)
                      <input
                        type="range"
                        min={20}
                        max={92}
                        value={Math.round(calibration.horizonYFrac * 100)}
                        onChange={(e) =>
                          setCalibration((prev) => ({
                            ...prev,
                            horizonYFrac: Number(e.target.value) / 100,
                          }))
                        }
                      />
                    </label>
                  </>
                )}
              </div>

              <div className="stat-box col" style={{ gap: "0.4rem" }}>
                <div className="stat-label">2. Détection ciel / obstacles</div>
                <div className="segmented">
                  {(
                    [
                      ["auto", "Auto"],
                      ["blue", "Ciel bleu"],
                      ["overcast", "Ciel couvert"],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      className={skyMode === val ? "active" : ""}
                      onClick={() => {
                        setSkyMode(val);
                        setManualEdited(false);
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <label className="field">
                  Sensibilité ({sensitivity} %)
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={sensitivity}
                    onChange={(e) => {
                      setSensitivity(Number(e.target.value));
                      setManualEdited(false);
                    }}
                  />
                </label>
                {manualEdited && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => runDetection(pano, calibration.horizonYFrac, sensitivity, skyMode)}
                  >
                    Réinitialiser la détection auto
                  </button>
                )}
              </div>

              <div className="stat-box col" style={{ gap: "0.4rem" }}>
                <div className="stat-label">3. Profil exporté</div>
                <label className="field">
                  Marge de sécurité (+{safetyMarginDeg}°)
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={1}
                    value={safetyMarginDeg}
                    onChange={(e) => setSafetyMarginDeg(Number(e.target.value))}
                  />
                </label>
                <label className="field">
                  Finesse de simplification
                  <select
                    value={simplifyEpsilonDeg}
                    onChange={(e) => setSimplifyEpsilonDeg(Number(e.target.value))}
                  >
                    <option value={0.8}>Haute précision (plus de points)</option>
                    <option value={1.5}>Équilibrée (recommandé)</option>
                    <option value={2.5}>Compacte (moins de points)</option>
                  </select>
                </label>
                <div className="muted mono" style={{ fontSize: "0.76rem" }}>
                  {generatedPoints.length} points · max {stats.max.toFixed(0)}° · moy {stats.mean.toFixed(0)}°
                </div>
              </div>
            </div>

            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="muted" style={{ fontSize: "0.8rem" }}>
                Photo : <strong className="mono">{pano.fileName}</strong> ({pano.naturalWidth}×{pano.naturalHeight} px)
              </span>
              <div className="row">
                <button type="button" className="btn" onClick={onClose}>
                  Annuler
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={generatedPoints.length === 0}
                  onClick={() =>
                    onApply(
                      generatedPoints,
                      `Horizon extrait de « ${pano.fileName} » (${generatedPoints.length} points, marge +${safetyMarginDeg}°). Pensez à enregistrer le site.`,
                    )
                  }
                >
                  Appliquer cet horizon ({generatedPoints.length} points)
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
