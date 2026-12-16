import { useState } from "react";

export function thumbnailUrl(targetId: string): string {
  return `/api/catalog/${encodeURIComponent(targetId)}/thumbnail`;
}

interface TargetThumbnailProps {
  targetId: string;
  size: number;
  onOpen: () => void;
}

/** Miniature de l'objet (photo Wikimedia ou relevé du ciel) ; un clic ouvre la photo HD. */
export function TargetThumbnail({ targetId, size, onOpen }: TargetThumbnailProps) {
  const [failed, setFailed] = useState(false);
  return (
    <span
      className="target-thumb"
      style={{ width: size, height: size }}
      title="Agrandir (photo HD)"
      onClick={(e) => {
        // Dans la liste du catalogue, la miniature est dans le bouton de sélection de la ligne
        e.stopPropagation();
        onOpen();
      }}
    >
      {!failed && (
        <img
          src={thumbnailUrl(targetId)}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
