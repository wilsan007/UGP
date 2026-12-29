import qrcode from "qrcode-generator";

import "./ui.css";

/** La marge blanche exigée par la norme, en modules. */
const MARGE = 4;

/**
 * Un QR code dessiné ICI, en SVG. Son contenu peut être un secret (double facteur) : il ne part
 * jamais vers un service qui fabriquerait l'image à notre place.
 */
export function QrCode({ contenu, legende }: { contenu: string; legende: string }) {
  const code = qrcode(0, "M"); // 0 : la plus petite taille qui suffit
  code.addData(contenu);
  code.make();
  const cote = code.getModuleCount();
  let trace = "";
  for (let y = 0; y < cote; y++) {
    for (let x = 0; x < cote; x++) if (code.isDark(y, x)) trace += `M${x + MARGE} ${y + MARGE}h1v1h-1z`;
  }
  const taille = cote + 2 * MARGE;
  return (
    <svg className="qr" role="img" aria-label={legende} viewBox={`0 0 ${taille} ${taille}`} shapeRendering="crispEdges">
      <path d={trace} fill="currentColor" />
    </svg>
  );
}
