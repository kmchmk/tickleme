/**
 * The stroking hand: drawn so that the fingertips are the point of contact, at the top-left of the box
 * (see HAND_TIP). Positioned and rotated by TouchLayer; `tickle` wiggles the fingers.
 */
export const HAND_TIP = { x: 0.3, y: 0.06 }; // where the fingertips touch, as a fraction of the box

export default function Hand({ handRef }: { handRef: React.Ref<HTMLDivElement> }) {
  return (
    <div ref={handRef} className="stroke-hand" aria-hidden>
      <svg viewBox="0 0 120 170" width="100%" height="100%">
        <defs>
          <linearGradient id="hand-skin" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f6d2b8" />
            <stop offset="0.55" stopColor="#eab896" />
            <stop offset="1" stopColor="#d39a78" />
          </linearGradient>
          <linearGradient id="hand-shade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#000" stopOpacity="0" />
            <stop offset="1" stopColor="#7a4630" stopOpacity="0.18" />
          </linearGradient>
        </defs>
        <g fill="url(#hand-skin)" stroke="#b97f60" strokeOpacity="0.55" strokeWidth="1.2">
          {/* palm and wrist */}
          <path d="M30 70 C26 96 30 122 44 140 L50 170 L104 170 L104 136 C112 118 112 92 104 72 Z" />
          {/* thumb */}
          <path d="M100 96 C110 84 116 72 113 62 C110 54 101 56 97 64 C93 72 90 82 88 92 Z" />
          {/* fingers: index, middle, ring, little (the fingers wiggle as one group) */}
          <g className="stroke-hand-fingers">
            <rect x="26" y="6" width="17" height="72" rx="8.5" transform="rotate(-6 34 42)" />
            <rect x="45" y="4" width="18" height="76" rx="9" />
            <rect x="65" y="10" width="17" height="70" rx="8.5" transform="rotate(5 73 45)" />
            <rect x="83" y="26" width="15" height="58" rx="7.5" transform="rotate(10 90 55)" />
          </g>
        </g>
        {/* nails */}
        <g fill="#fbe7da" opacity="0.85" className="stroke-hand-fingers">
          <ellipse cx="33.5" cy="14" rx="5" ry="6" transform="rotate(-6 34 42)" />
          <ellipse cx="54" cy="12" rx="5.4" ry="6.4" />
          <ellipse cx="73.5" cy="18" rx="5" ry="6" transform="rotate(5 73 45)" />
          <ellipse cx="90.5" cy="33" rx="4.4" ry="5.4" transform="rotate(10 90 55)" />
        </g>
        {/* knuckle creases and a soft shadow towards the wrist */}
        <g stroke="#b97f60" strokeOpacity="0.35" strokeWidth="1.1" fill="none" strokeLinecap="round">
          <path d="M30 52 q4 2 9 0M49 50 q4 2 9 0M68 54 q4 2 8 0" />
        </g>
        <path d="M30 70 C26 96 30 122 44 140 L50 170 L104 170 L104 136 C112 118 112 92 104 72 Z" fill="url(#hand-shade)" />
      </svg>
    </div>
  );
}
