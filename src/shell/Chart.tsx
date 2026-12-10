import { fmt } from '../lib/io';

/** axis: 'right' 인 계열은 오른쪽 눈금을 따로 쓴다(크기가 많이 다른 두 값을 함께 볼 때). */
export type Series = { name: string; values: (number | null)[]; color?: string; kind?: 'line' | 'bar'; axis?: 'left' | 'right' };

const COLORS = ['#1d4ed8', '#0f766e', '#b45309', '#7c3aed', '#be123c', '#475569'];

/** 가벼운 SVG 그림 — 막대와 꺾은선을 한 축에 그린다. 값 표가 따로 있으므로 그림은 흐름만 보여 준다. */
export function Chart({ labels, series, height = 240, unit = '' }: { labels: string[]; series: Series[]; height?: number; unit?: string }) {
  const hasRight = series.some((s) => s.axis === 'right');
  const W = 960, H = height, L = 56, R = hasRight ? 56 : 16, T = 16, B = 34;
  const nums = (right: boolean) => series.filter((s) => (s.axis === 'right') === right).flatMap((s) => s.values.filter((v): v is number => v != null));
  const max = Math.max(1, ...nums(false));
  const min = Math.min(0, ...nums(false));
  const span = max - min || 1;
  const max2 = Math.max(1, ...nums(true));
  const min2 = Math.min(0, ...nums(true));
  const span2 = max2 - min2 || 1;
  const n = Math.max(1, labels.length);
  const step = (W - L - R) / n;
  const x = (i: number) => L + step * (i + 0.5);
  const y1 = (v: number) => T + (H - T - B) * (1 - (v - min) / span);
  const y2 = (v: number) => T + (H - T - B) * (1 - (v - min2) / span2);
  const bars = series.filter((s) => s.kind === 'bar');
  const bw = Math.max(2, Math.min(28, (step * 0.7) / Math.max(1, bars.length)));
  const fracs = [0, 0.25, 0.5, 0.75, 1];
  const every = Math.ceil(n / 16);
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={series.map((s) => s.name).join(', ') + ' 흐름'} preserveAspectRatio="xMidYMid meet">
        {fracs.map((t, i) => {
          const yy = T + (H - T - B) * (1 - t);
          return (
            <g key={i}>
              <line x1={L} x2={W - R} y1={yy} y2={yy} className="chart__grid" />
              <text x={L - 8} y={yy + 4} textAnchor="end" className="chart__tick">{fmt(min + span * t)}</text>
              {hasRight && <text x={W - R + 8} y={yy + 4} textAnchor="start" className="chart__tick">{fmt(min2 + span2 * t)}</text>}
            </g>
          );
        })}
        {labels.map((l, i) => (i % every === 0 ? <text key={i} x={x(i)} y={H - 12} textAnchor="middle" className="chart__tick">{l}</text> : null))}
        {series.map((s, si) => {
          const color = s.color ?? COLORS[si % COLORS.length];
          const y = s.axis === 'right' ? y2 : y1;
          if (s.kind === 'bar') {
            const bi = bars.indexOf(s);
            return s.values.map((v, i) => v == null ? null : (
              <rect key={si + '-' + i} x={x(i) - (bw * bars.length) / 2 + bi * bw} y={Math.min(y(v), y(0))} width={bw - 1} height={Math.abs(y(v) - y(0))} fill={color} opacity={0.85}>
                <title>{`${labels[i]} ${s.name} ${fmt(v)}${unit}`}</title>
              </rect>
            ));
          }
          const pts = s.values.map((v, i) => (v == null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(' ');
          return (
            <g key={si}>
              <polyline points={pts} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" />
              {s.values.map((v, i) => v == null ? null : <circle key={i} cx={x(i)} cy={y(v)} r={n > 40 ? 1.5 : 3} fill={color}><title>{`${labels[i]} ${s.name} ${fmt(v)}${unit}`}</title></circle>)}
            </g>
          );
        })}
      </svg>
      <figcaption className="chart__legend">
        {series.map((s, si) => (
          <span key={si}><i style={{ background: s.color ?? COLORS[si % COLORS.length] }} />{s.name}{hasRight ? (s.axis === 'right' ? ' (오른쪽 눈금)' : ' (왼쪽 눈금)') : ''}</span>
        ))}
      </figcaption>
    </figure>
  );
}
