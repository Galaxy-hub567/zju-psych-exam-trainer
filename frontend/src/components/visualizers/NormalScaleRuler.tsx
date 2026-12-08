import React, { useState } from 'react';

function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

export const NormalScaleRuler: React.FC = () => {
  const [z, setZ] = useState(1.0);
  const tScore = 50 + 10 * z;
  const wdiq = 100 + 15 * z;
  const wechSub = 10 + 3 * z;
  const stanine = Math.min(9, Math.max(1, Math.round(5 + 2 * z)));
  const pr = normalCdf(z) * 100;

  const W = 460;
  const H = 140;
  const toX = (zv: number) => 24 + ((zv + 3.5) / 7) * (W - 48);
  const pdf = (zv: number) => (1 / Math.sqrt(2 * Math.PI)) * Math.exp((-zv * zv) / 2);
  const toY = (d: number) => H - 24 - (d / 0.42) * (H - 38);

  const curve: string[] = [];
  const shade: string[] = [`M${toX(-3.5).toFixed(1)},${H - 24}`];
  for (let i = 0; i <= 70; i++) {
    const zv = -3.5 + (i / 70) * 7;
    const x = toX(zv);
    const y = toY(pdf(zv));
    curve.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
    if (zv <= z) shade.push(`L${x.toFixed(1)},${y.toFixed(1)}`);
  }
  shade.push(`L${toX(z).toFixed(1)},${H - 24} Z`);

  return (
    <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-paper)] p-4">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
        <div>
          <h4 className="font-bold text-sm">正态分布与标准分数（Z / T / 韦氏 IQ / 标准九 / PR）联动标尺</h4>
          <p className="text-xs text-[var(--text-muted)]">拖动 Z 分数滑块，秒记考场必考的 4 套导出分数换算</p>
        </div>
        <div className="flex gap-1.5 text-xs">
          {[-2, -1, 0, 1, 1.5, 2].map((preset) => (
            <button key={preset} type="button" onClick={() => setZ(preset)} className="px-2 py-0.5 rounded border border-[var(--border-soft)] hover:bg-[var(--bg-subtle)] cursor-pointer tabular-nums">
              Z={preset}
            </button>
          ))}
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto bg-[var(--bg-card)] rounded-lg border border-[var(--border-soft)] mb-3">
        <path d={shade.join(' ')} fill="var(--accent-blue-soft)" />
        <path d={curve.join(' ')} fill="none" stroke="var(--accent-blue)" strokeWidth="2.5" />
        <line x1={toX(z)} y1={12} x2={toX(z)} y2={H - 24} stroke="var(--accent-terra)" strokeWidth="2" />
        {[-3, -2, -1, 0, 1, 2, 3].map((tk) => (
          <text key={tk} x={toX(tk)} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--text-muted)">{tk}</text>
        ))}
      </svg>

      <input type="range" min="-3" max="3" step="0.1" value={z} onChange={(e) => setZ(Number(e.target.value))} className="w-full accent-[var(--accent-blue)] mb-3" />

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-xs tabular-nums">
        <div className="p-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-soft)]">
          <div className="text-[var(--text-muted)]">标准 Z 分数</div>
          <div className="text-base font-bold text-[var(--accent-blue)]">{z.toFixed(1)}</div>
        </div>
        <div className="p-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-soft)]">
          <div className="text-[var(--text-muted)]">T 分数 (50+10Z)</div>
          <div className="text-base font-bold">{tScore.toFixed(0)}</div>
        </div>
        <div className="p-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-soft)]">
          <div className="text-[var(--text-muted)]">离差智商 (100+15Z)</div>
          <div className="text-base font-bold text-[var(--accent-emerald)]">{wdiq.toFixed(1)}</div>
        </div>
        <div className="p-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-soft)]">
          <div className="text-[var(--text-muted)]">韦氏量表分 (10+3Z)</div>
          <div className="text-base font-bold">{wechSub.toFixed(1)}</div>
        </div>
        <div className="p-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-soft)]">
          <div className="text-[var(--text-muted)]">百分等级 / 标准九</div>
          <div className="text-base font-bold text-[var(--accent-amber)]">{pr.toFixed(1)}% / {stanine}</div>
        </div>
      </div>
    </div>
  );
};
