import { memo } from 'react';

// Sample the ridges once. Each contour follows the same slope, drifting
// sideways towards the viewer to give the foreground more depth.
function ridge(x: number, depth: number) {
  const t = x / 1440;
  const slope = Math.cos(6.28 * t + depth * 0.85);
  const fold = Math.sin(13 * t - depth * 2.7);
  const detail = Math.cos(31 * t + depth * 4) + 0.32 * Math.sin(55 * t - depth * 2);
  return 128 - 55 * slope - 38 * fold - 12 * detail + depth * 275;
}

const contours = Array.from({ length: 68 }, (_, i) => {
  const depth = i / 67;
  const points = Array.from({ length: 181 }, (_, j) => {
    const x = j * 8;
    return x + ',' + ridge(x, depth).toFixed(1);
  });
  return 'M' + points.join(' ');
});

export const Nightscape = memo(function Nightscape({ lunar = false }: { lunar?: boolean }) {
  return (
    <svg className="nightscape" viewBox="0 0 1440 320" preserveAspectRatio="none" fill="none" aria-hidden="true">
      {lunar ? (
        <g stroke="currentColor" strokeWidth=".85">
          {Array.from({ length: 35 }, (_, index) => (
            <ellipse key={index} cx="720" cy={675 + index * 23} rx={945 + index * 13} ry={485 + index * 15} />
          ))}
        </g>
      ) : (
        <g stroke="currentColor" strokeWidth=".9">
          {contours.map((path, index) => <path key={index} d={path} />)}
        </g>
      )}
    </svg>
  );
});

export function Eclipse() {
  return (
    <svg className="eclipse" viewBox="0 0 164 105" fill="none" aria-hidden="true">
      <g transform="rotate(-23 82 52)">
        <circle cx="82" cy="52" r="40" stroke="currentColor" strokeOpacity=".22" strokeDasharray="1 4" />
        <ellipse cx="82" cy="52" rx="78" ry="14" stroke="currentColor" strokeOpacity=".55" />
        <circle cx="82" cy="52" r="33" fill="var(--bg-base)" stroke="currentColor" strokeWidth="1.3" />
        <path d="M82 19a33 33 0 0 0 0 66c-25-10-25-56 0-66Z" fill="currentColor" />
        <path d="M4 52a78 14 0 0 0 156 0" stroke="currentColor" />
        <circle cx="134" cy="62.4" r="3.5" fill="currentColor" />
      </g>
      <path d="M40 8q0 10 9 10-9 0-9 10 0-10-9-10 9 0 9-10M133 66q0 6 6 6-6 0-6 6 0-6-6-6 6 0 6-6" fill="currentColor" />
    </svg>
  );
}
