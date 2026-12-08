import React, { useState } from 'react';

export const ReliabilityCalcViz: React.FC = () => {
  const [rHalf, setRHalf] = useState(0.6);
  const [k, setK] = useState(2);
  const [sd, setSd] = useState(12);
  const [xObs, setXObs] = useState(80);

  const rNew = (k * rHalf) / (1 + (k - 1) * rHalf);
  const sem = sd * Math.sqrt(Math.max(0, 1 - rNew));
  const ciLo = xObs - 1.96 * sem;
  const ciHi = xObs + 1.96 * sem;

  const minAxis = Math.min(40, ciLo - 10);
  const maxAxis = Math.max(120, ciHi + 10);
  const toPct = (v: number) => ((v - minAxis) / (maxAxis - minAxis)) * 100;

  return (
    <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-paper)] p-4">
      <h4 className="font-bold text-sm mb-1">斯皮尔曼-布朗（Spearman-Brown）与测量标准误 $SE_M$ 置信区间计算器</h4>
      <p className="text-xs text-[var(--text-muted)] mb-3">实时模拟历年必考“分半校正 → 整卷信度 → SEM → 95% 真分数置信区间”计算链条</p>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs tabular-nums mb-4">
        <label className="block bg-[var(--bg-card)] p-2.5 rounded-lg border border-[var(--border-soft)]">
          <div className="flex justify-between mb-1"><span>基础相关 r</span><strong>{rHalf.toFixed(2)}</strong></div>
          <input type="range" min="0.2" max="0.95" step="0.05" value={rHalf} onChange={(e) => setRHalf(Number(e.target.value))} className="w-full accent-[var(--accent-blue)]" />
        </label>
        <label className="block bg-[var(--bg-card)] p-2.5 rounded-lg border border-[var(--border-soft)]">
          <div className="flex justify-between mb-1"><span>长度倍数 k</span><strong>{k}x</strong></div>
          <input type="range" min="1" max="5" step="0.5" value={k} onChange={(e) => setK(Number(e.target.value))} className="w-full accent-[var(--accent-blue)]" />
        </label>
        <label className="block bg-[var(--bg-card)] p-2.5 rounded-lg border border-[var(--border-soft)]">
          <div className="flex justify-between mb-1"><span>整卷标准差 S</span><strong>{sd}</strong></div>
          <input type="range" min="3" max="25" step="1" value={sd} onChange={(e) => setSd(Number(e.target.value))} className="w-full accent-[var(--accent-emerald)]" />
        </label>
        <label className="block bg-[var(--bg-card)] p-2.5 rounded-lg border border-[var(--border-soft)]">
          <div className="flex justify-between mb-1"><span>观测分数 X</span><strong>{xObs}</strong></div>
          <input type="range" min="50" max="110" step="1" value={xObs} onChange={(e) => setXObs(Number(e.target.value))} className="w-full accent-[var(--accent-terra)]" />
        </label>
      </div>

      <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-soft)] space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs tabular-nums">
          <div>校正后整卷信度：<strong className="text-[var(--accent-blue)]">{rNew.toFixed(4)}</strong></div>
          <div>测量标准误 SEM：<strong className="text-[var(--accent-emerald)]">{sem.toFixed(2)}</strong></div>
          <div>95% 置信区间：<strong className="text-[var(--accent-terra)]">[{ciLo.toFixed(2)}, {ciHi.toFixed(2)}]</strong></div>
        </div>
        <div className="relative h-7 bg-[var(--bg-subtle)] rounded-full overflow-hidden">
          <div
            className="absolute top-1 bottom-1 rounded-full bg-[var(--accent-blue-soft)] border border-[var(--accent-blue)]"
            style={{ left: `${toPct(ciLo)}%`, width: `${Math.max(2, toPct(ciHi) - toPct(ciLo))}%` }}
          />
          <div
            className="absolute top-0 bottom-0 w-1 bg-[var(--accent-terra)]"
            style={{ left: `${toPct(xObs)}%` }}
          />
        </div>
        <div className="flex justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
          <span>{minAxis.toFixed(0)}</span>
          <span>中心 X = {xObs}（±1.96×SEM）</span>
          <span>{maxAxis.toFixed(0)}</span>
        </div>
      </div>
    </div>
  );
};
