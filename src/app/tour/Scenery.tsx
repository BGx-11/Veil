// Seed the artwork so every static export has the same skyline.
function sequence(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function NightSky() {
  const random = sequence(87);
  return (
    <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">
      <defs>
        <linearGradient id="veil-glow" x2="0" y2="1">
          <stop stopColor="#9ecaff" stopOpacity="0" />
          <stop offset=".8" stopColor="#adc6ff" stopOpacity=".2" />
          <stop offset="1" stopColor="#e3dcff" stopOpacity=".5" />
        </linearGradient>
        <filter id="sky-soft" x="-20%" y="-50%" width="140%" height="200%">
          <feGaussianBlur stdDeviation="18" />
        </filter>
      </defs>
      <g filter="url(#sky-soft)" fill="url(#veil-glow)">
        <path d="M-90 -60H600V512Q320 500 165 230T-90 15Z" />
        <path d="M770 615C1000 535 1200 520 1410 245S1660 134 1770 88V-100H780Z" />
        <path d="M850 600Q1130 545 1450 290T1740 80V-90H850Z" />
      </g>
      {Array.from({ length: 155 }, (_, i) => (
        <circle key={i} cx={Math.floor(random() * 1600)} cy={Math.floor(random() * 750)}
          r={i % 9 === 0 ? 1.6 : 0.85} fill="white" opacity={random() * 0.65 + 0.14} />
      ))}
      <g fill="#ebf4ff">
        <path d="M290 240l2 9 8 2-8 2-2 9-2-9-8-2 8-2zM1400 160l1 6 6 1-6 1-1 6-1-6-6-1 6-1z" />
        <path d="M120 390l1 6 6 1-6 1-1 6-1-6-6-1 6-1zM1260 366l1 7 7 1-7 1-1 7-1-7-7-1 7-1z" />
      </g>
    </svg>
  );
}

// Break up the edges of each ridge without shipping an image or running a render loop.
function ridge(seed: number, peaks: number[], roughness: number) {
  const random = sequence(seed);
  const points = ["M0 335"];
  const width = 1200 / (peaks.length - 1);
  let noise = 0;
  for (let x = 0; x <= 1200; x += 4) {
    const i = Math.min(peaks.length - 2, Math.floor(x / width));
    const t = x / width - i;
    noise = noise * 0.78 + (random() - 0.5) * roughness;
    points.push(`L${x} ${Math.round(peaks[i] * (1 - t) + peaks[i + 1] * t + noise)}`);
  }
  return points.join("") + "V335Z";
}

function Pines({ seed, end, scale }: { seed: number; end: number; scale: number }) {
  const random = sequence(seed);
  return Array.from({ length: 82 }, (_, i) => {
    const x = Math.round(random() * end);
    const slope = (end - x) / end;
    const size = (0.08 + slope * (0.18 + random() * 0.86)) * scale;
    return <use key={i} href="#pine" transform={`translate(${x} ${Math.round(358 - slope * 32)}) scale(${size.toFixed(2)})`} />;
  });
}

export function Lake() {
  const random = sequence(52);
  return (
    <svg aria-hidden="true" viewBox="0 0 1200 488" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">
      <defs>
        <linearGradient id="evening" x2="0" y2="1">
          <stop stopColor="#4f6494" />
          <stop offset=".35" stopColor="#b6abd0" />
          <stop offset=".67" stopColor="#ffbd99" />
          <stop offset="1" stopColor="#ac9bd1" />
        </linearGradient>
        <radialGradient id="sunlight">
          <stop stopColor="#ffe2ad" />
          <stop offset=".5" stopColor="#ffae8c" stopOpacity=".55" />
          <stop offset="1" stopColor="#ef9ba3" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="water" x2="0" y2="1">
          <stop stopColor="#edb4ae" />
          <stop offset=".42" stopColor="#827fba" />
          <stop offset="1" stopColor="#273961" />
        </linearGradient>
        <path id="pine" d="M0 0V-110M0-126l-7 31 4-3-10 25 7-4-11 27 10-5-15 31 13-6-16 27L0-10 24-4 10-30l10 6L8-55l9 6L6-78l7 4L4-100l3 4z" />
        <g id="shore">
          <path fill="#b585a1" d={ridge(8, [150, 172, 144, 173, 215, 183, 204, 232, 246, 230, 178, 202, 155], 7)} />
          <path fill="#83759e" d={ridge(5, [120, 150, 205, 193, 240, 220, 248, 266, 281, 267, 235, 196, 182], 6)} />
          <path fill="#545b8c" d={ridge(12, [100, 130, 180, 213, 251, 270, 286, 290, 300, 282, 261, 237, 208], 4)} />
          <path fill="#343f70" d={ridge(15, [218, 235, 268, 286, 300, 310, 330, 319, 313, 298, 269, 232, 175], 4)} />
          <path fill="#202f54" d={ridge(10, [223, 248, 270, 305, 319, 325, 334, 335, 333, 315, 304, 288, 268], 3)} />
        </g>
        <g id="forest" fill="#111e38" stroke="#111e38" strokeWidth="3">
          <path d="M0 310L393 358L0 369ZM1200 308L915 358L1200 367Z" />
          <Pines seed={19} end={390} scale={1.95} />
          <g transform="translate(1200 0) scale(-1 1)"><Pines seed={2} end={284} scale={1.44} /></g>
        </g>
      </defs>
      <path fill="url(#evening)" d="M0 0h1200v488H0z" />
      <ellipse fill="url(#sunlight)" cx="815" cy="202" rx="470" ry="310" />
      <circle cx="818" cy="199" r="62" fill="#ffeed0" />
      <g fill="#fff" opacity=".22">
        <path d="M300 108Q510 114 645 132L790 147 536 127ZM686 159L1010 129 912 142ZM936 115L1160 88 1011 111Z" />
        <path d="M500 205L660 190 845 194 687 199ZM835 176L1200 137 999 168Z" />
      </g>
      <use href="#shore" />
      <path d="M0 335h1200v153H0z" fill="url(#water)" />
      <use href="#shore" transform="translate(0 670) scale(1 -1)" opacity=".52" />
      <use href="#forest" />
      <use href="#forest" transform="translate(0 716) scale(1 -1)" opacity=".55" />
      <g strokeLinecap="round">
        {Array.from({ length: 120 }, (_, i) => {
          const y = 337 + Math.floor(random() * 150);
          const x = i % 3 ? random() * 1200 : 806 + (random() - .5) * (y - 260);
          return <path key={i} d={`M${Math.round(x)} ${y}h${Math.round(random() * 50 + 6)}`}
            stroke={i % 3 ? "#bcc2f0" : "#ffdda9"} opacity={i % 3 ? ".22" : ".7"} />;
        })}
      </g>
      <path d="M704 104q8-1 11 6 3-8 12-9M736 92q5 0 8 5 1-6 7-7M674 92q5 0 8 5 1-6 7-7"
        stroke="#42436a" strokeWidth="2" fill="none" />
    </svg>
  );
}
