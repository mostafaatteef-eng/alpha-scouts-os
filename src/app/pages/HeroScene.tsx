/**
 * HeroScene — the camp at night, drawn.
 *
 * The hero used to hold a screenshot of the dashboard, which showed a parent the inside of a system they had not
 * joined yet. This is the opposite: one scouting scene, line art in the owner's own palette, with a tent, a fire, a
 * compass and a badge on the same ground plane so it reads as a place rather than as a set of icons.
 *
 * Rules it is built to keep:
 *   - the owner's three colours only: petrol #0C5158, gold #FBC854, paper #E5DDD5, plus darker and lighter petrol
 *     tones so the tent has a lit side and the ridges have depth. No gradients, no glow, no blur, no photographs,
 *     no faces.
 *   - motion that earns itself and stays quiet: firelight, rising embers and smoke, a slow twinkle, a compass needle
 *     that settles and then sways, and one glint travelling the badge rim. Everything stops under
 *     prefers-reduced-motion, and the still frame is the finished drawing.
 *   - one 4:3 composition with the camp low and wide, so the same drawing holds at 350px wide in a phone column and
 *     at 560px on a desktop.
 */
const STARS: ReadonlyArray<readonly [number, number, number]> = [
  [64, 60, 1.8],
  [104, 108, 1.3],
  [150, 44, 2.1],
  [198, 96, 1.4],
  [250, 38, 1.5],
  [302, 84, 1.2],
  [344, 44, 1.8],
  [398, 92, 1.4],
  [428, 40, 1.5],
  [498, 120, 1.3],
  [524, 48, 1.6],
  [80, 150, 1.2],
  [278, 128, 1.3],
  [360, 140, 1.4],
  [456, 160, 1.2],
  [212, 160, 1.1],
];

/** Tufts of grass on the near ground: three blades each, so the field is a field and not a dashed line. */
const TUFTS: ReadonlyArray<readonly [number, number, number, number]> = [
  [36, 386, -12, 1.15], [64, 412, 8, 0.9], [112, 352, 6, 0.8], [150, 400, -10, 1.25],
  [196, 366, 9, 0.75], [238, 412, -6, 1.05], [286, 348, 7, 0.85], [322, 392, -11, 1.2],
  [126, 372, 7, 0.9], [168, 344, -6, 0.75], [214, 390, 10, 0.95], [252, 352, -8, 0.8],
  [176, 410, -5, 1.1], [244, 372, 6, 0.7],
  [368, 356, 8, 0.7], [416, 404, -8, 1.1], [462, 362, 10, 0.9], [508, 398, -7, 1.2],
  [542, 356, 6, 0.8], [86, 344, 5, 0.7],
];

function Pine({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} className="lp-scene__pine">
      <path d="M0 0 V-11" />
      <path d="M-17 -13 L0 -36 L17 -13 Z" />
      <path d="M-14 -32 L0 -53 L14 -32 Z" />
      <path d="M-10 -49 L0 -70 L10 -49 Z" />
    </g>
  );
}

export function HeroScene({ label }: { label: string }) {
  return (
    <svg className="lp-scene__art" viewBox="0 0 560 420" role="img" aria-label={label}>
      <rect width="560" height="420" fill="#0C5158" />

      {/* ---- sky: the moon, and stars that breathe ------------------------------------------------------- */}
      <g>
        <circle cx="466" cy="76" r="30" fill="#FBC854" />
        <circle cx="481" cy="64" r="26" fill="#0C5158" />
        {STARS.map(([cx, cy, r], i) => (
          <circle
            key={`${cx}-${cy}`}
            className="lp-scene__star"
            cx={cx}
            cy={cy}
            r={r}
            fill="#E5DDD5"
            style={{ animationDelay: `-${(i * 0.63).toFixed(2)}s` }}
          />
        ))}
        <path
          className="lp-scene__star"
          d="M0 -10 L2.4 -2.4 L10 0 L2.4 2.4 L0 10 L-2.4 2.4 L-10 0 L-2.4 -2.4 Z"
          transform="translate(150 44)"
          fill="#E5DDD5"
          style={{ animationDelay: '-1.1s' }}
        />
        <path
          className="lp-scene__star"
          d="M0 -7 L1.7 -1.7 L7 0 L1.7 1.7 L0 7 L-1.7 1.7 L-7 0 L-1.7 -1.7 Z"
          transform="translate(344 44)"
          fill="#E5DDD5"
          style={{ animationDelay: '-2.4s' }}
        />
        {/* One constellation, the way a scout learns the sky: thin lines between seven stars, quiet enough to find. */}
        <g stroke="#E5DDD5" strokeWidth="1.2" opacity="0.3" strokeLinecap="round">
          <path d="M66 84 L104 108 L146 92 L172 126 L214 112 L244 140 L198 150" fill="none" />
        </g>
        <g fill="#E5DDD5" opacity="0.75">
          {[[66, 84], [104, 108], [146, 92], [172, 126], [214, 112], [244, 140], [198, 150]].map(([cx, cy]) => (
            <circle key={`c-${cx}-${cy}`} cx={cx} cy={cy} r="2.1" />
          ))}
        </g>
      </g>

      {/* ---- two ridges, flat tones, so the camp sits in a landscape ------------------------------------- */}
      <path d="M0 226 L74 196 L152 222 L238 188 L322 216 L408 190 L486 214 L560 198 L560 420 L0 420 Z" fill="#0A464C" />
      <path d="M0 272 C88 258 166 270 250 262 C338 254 450 266 560 256 L560 420 L0 420 Z" fill="#093D43" />

      {/* ---- the treeline, on the far ridge: line art, thinner and paler than the camp so it sits back ---- */}
      <g className="lp-scene__treeline" fill="#072F35" stroke="#0A434A" strokeWidth="1.2" strokeLinejoin="round">
        <Pine x={22} y={276} s={1.15} />
        <Pine x={58} y={264} s={0.9} />
        <Pine x={92} y={272} s={0.66} />
        <Pine x={118} y={262} s={0.52} />
        <Pine x={444} y={266} s={0.62} />
        <Pine x={474} y={274} s={0.86} />
        <Pine x={508} y={262} s={1.05} />
        <Pine x={540} y={272} s={0.8} />
      </g>

      {/* ---- the tent: one triangle, lit on the fire side, a doorway cut into it ---------------------------- */}
      <g>
        <ellipse cx="188" cy="320" rx="100" ry="8" fill="#082F34" opacity="0.5" />
        <path d="M188 176 L96 318 L280 318 Z" fill="#0B4E55" />
        <path d="M188 176 L280 318 L188 318 Z" fill="#0D565D" />
        <path d="M188 176 L96 318 L280 318 Z" fill="none" stroke="#E5DDD5" strokeWidth="3.4" strokeLinejoin="round" />
        <path d="M204 318 L204 252 L217 218 L230 252 L230 318 Z" fill="#062F34" />
        <path d="M204 258 Q194 274 201 296" fill="none" stroke="#E5DDD5" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
        <path d="M230 318 L240 318" stroke="#E5DDD5" strokeWidth="2" strokeLinecap="round" opacity="0.4" />
        <path d="M188 176 L188 158" stroke="#E5DDD5" strokeWidth="3" strokeLinecap="round" />
        <path d="M188 158 L220 167 L188 175 Z" fill="#FBC854" />
      </g>

      {/* ---- the badge, sewn to the shaded side of the tent, one glint travelling its rim ------------------ */}
      <g transform="translate(146 268) rotate(-6)">
        <circle r="15" fill="#0A434A" stroke="#E5DDD5" strokeWidth="2.4" />
        <path d="M0 -8.5 L2.6 -2.6 L8.5 0 L2.6 2.6 L0 8.5 L-2.6 2.6 L-8.5 0 L-2.6 -2.6 Z" fill="#FBC854" />
        <circle className="lp-scene__glint" r="15" fill="none" stroke="#FBC854" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="9 85" />
      </g>

      {/* ---- a pack set down beside the door: the camp is somebody's, without a single face ---------------- */}
      {/* ---- the fire: logs, three flames, embers, smoke, and a flat pool of light on the ground --------- */}
      <ellipse cx="372" cy="322" rx="64" ry="15" fill="#0E6068" />
      <g>
        <path d="M342 328 L402 316" stroke="#E5DDD5" strokeWidth="4.4" strokeLinecap="round" />
        <path d="M346 316 L398 330" stroke="#E5DDD5" strokeWidth="4.4" strokeLinecap="round" />
        <path className="lp-scene__flame lp-scene__flame--1" d="M372 258 C356 280 353 296 372 312 C391 296 388 280 372 258 Z" fill="#FBC854" />
        <path className="lp-scene__flame lp-scene__flame--2" d="M350 278 C340 294 342 306 354 314 C366 306 362 292 350 278 Z" fill="#FBC854" opacity="0.92" />
        <path className="lp-scene__flame lp-scene__flame--3" d="M394 274 C384 292 387 305 398 313 C409 304 406 290 394 274 Z" fill="#FBC854" opacity="0.86" />
        <circle className="lp-scene__ember lp-scene__ember--1" cx="370" cy="278" r="2" fill="#FBC854" />
        <circle className="lp-scene__ember lp-scene__ember--2" cx="378" cy="272" r="1.6" fill="#FBC854" />
        <circle className="lp-scene__ember lp-scene__ember--3" cx="364" cy="282" r="1.4" fill="#FBC854" />
      </g>
      <g fill="none" stroke="#E5DDD5" strokeWidth="3.2" strokeLinecap="round" opacity="0.5">
        <path className="lp-scene__smoke lp-scene__smoke--1" d="M366 250 C354 228 378 214 366 192 C356 174 372 160 362 142" />
        <path className="lp-scene__smoke lp-scene__smoke--2" d="M378 252 C392 230 370 214 382 194 C392 176 378 164 386 148" />
      </g>

      {/* ---- stones at the edge of the fire -------------------------------------------------------------- */}
      <g fill="#0B474D" stroke="#E5DDD5" strokeWidth="2.2" strokeLinejoin="round">
        <path d="M318 332 L330 326 L342 332 L330 337 Z" />
        <path d="M404 330 L414 325 L424 331 L413 336 Z" />
        <path d="M296 344 L306 340 L314 345 L304 349 Z" opacity="0.85" />
      </g>

      {/* ---- the compass, dropped on the grass, its needle settling ------------------------------------- */}
      <path d="M126 372 C126 366 134 362 142 363 C150 364 154 368 152 373 C149 378 132 378 126 372 Z" fill="#0B474D" stroke="#E5DDD5" strokeWidth="2.2" strokeLinejoin="round" opacity="0.9" />
      <g transform="translate(84 356) rotate(-9)" className="lp-scene__compass">
        <circle r="31" fill="#0B474D" stroke="#E5DDD5" strokeWidth="3" />
        <circle r="23" fill="none" stroke="#E5DDD5" strokeWidth="1.6" opacity="0.6" />
        <g stroke="#E5DDD5" strokeWidth="2.2" strokeLinecap="round" opacity="0.85">
          <path d="M0 -28 L0 -23" />
          <path d="M0 28 L0 23" />
          <path d="M-28 0 L-23 0" />
          <path d="M28 0 L23 0" />
          <path d="M-19 -19 L-15.5 -15.5" />
          <path d="M19 -19 L15.5 -15.5" />
          <path d="M-19 19 L-15.5 15.5" />
          <path d="M19 19 L15.5 15.5" />
        </g>
        <g className="lp-scene__needle-settle">
          <g className="lp-scene__needle-sway">
            <path d="M0 -21 L5 0 L0 6 L-5 0 Z" fill="#FBC854" />
            <path d="M0 6 L0 15" stroke="#E5DDD5" strokeWidth="2.6" strokeLinecap="round" />
            <circle r="2.4" fill="#E5DDD5" />
          </g>
        </g>
      </g>

      {/* ---- the field: tufts of grass, so the ground reads as ground ----------------------------------- */}
      <g stroke="#E5DDD5" strokeWidth="1.8" strokeLinecap="round" opacity="0.3">
        {TUFTS.map(([x, y, r, s]) => (
          <g key={`${x}-${y}`} transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
            <path d="M0 0 L0 -14" />
            <path d="M-6 -3 L-11 -13" />
            <path d="M6 -3 L11 -12" />
            <path d="M-2 -1 L-4 -9" />
          </g>
        ))}
      </g>

      {/* ---- the near ground, in silhouette: a dark band of grass in front of the camp, so the scene has depth
              instead of a flat plane of objects --------------------------------------------------------------- */}
      <path d="M0 392 C70 378 140 388 210 384 C286 380 356 392 432 386 C492 382 528 388 560 384 L560 420 L0 420 Z" fill="#062E33" />
      <g stroke="#062E33" strokeWidth="3" strokeLinecap="round" fill="none">
        <path d="M24 396 C26 386 30 380 36 374" />
        <path d="M34 396 C36 388 40 382 46 378" />
        <path d="M96 394 C98 384 102 378 108 372" />
        <path d="M104 394 C108 386 112 380 118 376" />
        <path d="M186 392 C188 382 192 376 198 370" />
        <path d="M196 392 C200 384 204 378 210 374" />
        <path d="M300 394 C302 384 306 378 312 372" />
        <path d="M310 394 C314 386 318 380 324 376" />
        <path d="M412 392 C414 382 418 376 424 370" />
        <path d="M422 392 C426 384 430 378 436 374" />
        <path d="M508 394 C510 384 514 378 520 372" />
        <path d="M518 394 C522 386 526 380 532 376" />
      </g>
    </svg>
  );
}
