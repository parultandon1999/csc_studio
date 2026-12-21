/**
 * Procedural offline-ready formal attire & collar overlays (SVG -> HTMLImageElement)
 * for quick passport / ID photo touch-ups when customers arrive in casual attire.
 */

export interface SuitOverlaySpec {
  id: string;
  label: string;
  jacket: string;
  lapel: string;
  shirt: string;
  tie?: string;
}

export const SUIT_OVERLAYS: SuitOverlaySpec[] = [
  { id: "navy_tie", label: "Navy Suit", jacket: "#1b2845", lapel: "#121c33", shirt: "#f8fafc", tie: "#7f1d1d" },
  { id: "black_tie", label: "Black Blazer", jacket: "#18181b", lapel: "#09090b", shirt: "#ffffff", tie: "#1e293b" },
  { id: "charcoal", label: "Charcoal Coat", jacket: "#334155", lapel: "#1e293b", shirt: "#f1f5f9", tie: "#0f766e" },
  { id: "formal_shirt", label: "White Shirt", jacket: "#f8fafc", lapel: "#e2e8f0", shirt: "#ffffff" },
  { id: "women_blazer", label: "Formal Coat", jacket: "#1e293b", lapel: "#0f172a", shirt: "#f8fafc" },
];

export function buildSuitSvg(spec: SuitOverlaySpec): string {
  const tiePath = spec.tie
    ? `<polygon points="184,12 216,12 206,36 194,36" fill="${spec.tie}" />
       <polygon points="194,36 206,36 216,170 200,192 184,170" fill="${spec.tie}" />`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 220" width="400" height="220">
    <!-- Shoulders & jacket body -->
    <path d="M12,220 L18,125 C22,82 75,54 148,38 L200,145 L252,38 C325,54 378,82 382,125 L388,220 Z" fill="${spec.jacket}" />
    <!-- Inner shirt V -->
    <path d="M148,38 L200,0 L252,38 L200,185 Z" fill="${spec.shirt}" />
    <!-- Tie (optional) -->
    ${tiePath}
    <!-- Crisp shirt collar -->
    <path d="M148,38 L178,10 L198,42 L166,64 Z" fill="${spec.shirt}" stroke="#cbd5e1" stroke-width="1.5"/>
    <path d="M252,38 L222,10 L202,42 L234,64 Z" fill="${spec.shirt}" stroke="#cbd5e1" stroke-width="1.5"/>
    <!-- Left & right lapels -->
    <path d="M148,38 L122,74 L148,88 L138,106 L200,192 L182,118 Z" fill="${spec.lapel}" opacity="0.92" />
    <path d="M252,38 L278,74 L252,88 L262,106 L200,192 L218,118 Z" fill="${spec.lapel}" opacity="0.92" />
  </svg>`;
}

export function renderSuitOverlayImage(spec: SuitOverlaySpec): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const svg = buildSuitSvg(spec);
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to render suit overlay"));
    img.src = dataUrl;
  });
}
