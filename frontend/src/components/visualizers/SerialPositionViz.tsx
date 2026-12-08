import React, { useState } from 'react';

export const SerialPositionViz: React.FC = () => {
  const [cond, setCond] = useState<'immediate' | 'delay30' | 'fast'>('immediate');

  const curves = {
    immediate: {
      pts: [82, 65, 45, 34, 30, 32, 36, 48, 68, 90],
      desc: '立即自由回忆：出现典型 U 型曲线——首因效应（前几个词获充分复述进入 LTM）+ 近因效应（最后几个词仍停留在工作记忆/STM）。',
    },
    delay30: {
      pts: [80, 64, 44, 33, 29, 31, 34, 36, 34, 32],
      desc: '词表后倒数 30 秒再回忆（Glanzer & Cunitz）：近因效应彻底消失（STM 信息被倒数干扰清空），首因效应完好（已入 LTM）→ 支持 WM 与 LTM 双分离！',
    },
    fast: {
      pts: [52, 42, 34, 30, 28, 30, 35, 47, 68, 88],
      desc: '加快呈现速度：复述时间不足导致首因效应显著下降，而近因效应基本不受影响 → 反向双分离！',
    },
  };

  const cur = curves[cond];
  const W = 440;
  const H = 160;
  const toX = (i: number) => 36 + (i / 9) * (W - 56);
  const toY = (v: number) => H - 24 - (v / 100) * (H - 40);
  const path = cur.pts.map((v, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(v).toFixed(1)}`).join(' ');

  return (
    <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-paper)] p-4">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
        <h4 className="font-bold text-sm">序列位置效应（首因 vs. 近因）双分离动态曲线</h4>
        <div className="flex gap-1.5 text-xs">
          {[
            ['immediate', '立即回忆 (U型)'],
            ['delay30', '延迟30s倒数 (近因消失)'],
            ['fast', '加快呈现 (首因下降)'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setCond(id as typeof cond)}
              className={`px-2.5 py-1 rounded-lg border cursor-pointer ${cond === id ? 'bg-[var(--accent-blue)] text-white border-[var(--accent-blue)]' : 'bg-[var(--bg-card)] border-[var(--border-soft)]'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto bg-[var(--bg-card)] rounded-lg border border-[var(--border-soft)] mb-2">
        {[25, 50, 75, 100].map((y) => (
          <g key={y}>
            <line x1={32} y1={toY(y)} x2={W - 14} y2={toY(y)} stroke="var(--border-soft)" strokeDasharray="3 3" />
            <text x={28} y={toY(y) + 3} textAnchor="end" fontSize="9" fill="var(--text-muted)">{y}%</text>
          </g>
        ))}
        <path d={path} fill="none" stroke="var(--accent-blue)" strokeWidth="2.8" />
        {cur.pts.map((v, i) => (
          <g key={i}>
            <circle cx={toX(i)} cy={toY(v)} r="4" fill={i < 2 ? 'var(--accent-emerald)' : i >= 8 ? 'var(--accent-terra)' : 'var(--accent-blue)'} />
            <text x={toX(i)} y={H - 7} textAnchor="middle" fontSize="9" fill="var(--text-muted)">第{i + 1}词</text>
          </g>
        ))}
      </svg>
      <p className="text-xs text-[var(--text-ink)]">{cur.desc}</p>
    </div>
  );
};
