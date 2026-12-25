import { memo } from 'react';

const SETS = [['#14213d', '#ff5130', '#f4e3c1'], ['#1b5e5a', '#ffc145', '#f7f3e8'], ['#6d213c', '#f29ca3', '#fdf0d5'], ['#274690', '#9bd1e5', '#fff3b0'], ['#3f3047', '#f2a541', '#d9e4ec']];
const hash = (text) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const four = [0, 1, 2, 3];

const patterns = [
  (a, b) => <>{four.map((i) => <circle key={i} cx="0" cy="100" r={92 - i * 22} fill={i % 2 ? b : a} />)}</>,
  (a, b) => <>{four.map((i) => <rect key={i} x={10 + i * 21} y={12 + ((i * 29) % 47)} width="14" height={76 - ((i * 29) % 47)} rx="7" fill={i % 3 ? a : b} />)}</>,
  (a, b) => <><circle cx="50" cy="50" r="36" fill={a} /><path d="M14 50a36 36 0 0 0 72 0z" fill={b} /><circle cx="50" cy="50" r="7" /></>,
  (a, b) => <>{four.map((i) => <path key={i} d={`M-10 ${24 + i * 20}q15-18 30 0t30 0 30 0 30 0`} stroke={i % 2 ? b : a} strokeWidth="9" fill="none" />)}</>,
  (a, b) => <><path d="M0 100L50 14l50 86z" fill={a} /><path d="M28 100L64 42l36 58z" fill={b} /></>,
  (a, b) => <>{four.map((i) => <path key={i} d="M0 0h42a42 42 0 0 1-42 42z" transform={`translate(${(i % 2) * 50 + 4} ${(i > 1 ? 50 : 0) + 4}) rotate(${(i % 2) * 90 + (i > 1 ? 180 : 0)} 21 21)`} fill={i % 3 ? a : b} />)}</>,
  (a, b) => <><rect x="14" y="14" width="72" height="72" fill={a} transform="rotate(12 50 50)" /><rect x="30" y="30" width="40" height="40" fill={b} transform="rotate(38 50 50)" /></>,
];

/** Every track and playlist gets its own sleeve, drawn from its name. */
export const Cover = memo(function Cover({ seed, colors, image }) {
  if (image) return <img className="cover" src={image} alt="" loading="lazy" />;
  const h = hash(seed);
  const [base, a, b] = colors?.length ? colors : SETS[h % SETS.length];
  return (
    <svg className="cover" viewBox="0 0 100 100" aria-hidden="true">
      <rect width="100" height="100" fill={base} />{patterns[(h >>> 8) % patterns.length](a, b)}
    </svg>
  );
});
export const TrackCover = ({ track }) => <Cover seed={track.key} colors={track.colors} image={track.image} />;
