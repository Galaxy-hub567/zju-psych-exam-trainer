import React, { useState } from 'react';

export const PosnerCueingViz: React.FC = () => {
  const [soa, setSoa] = useState<'short' | 'long'>('short');
  const data = soa === 'short'
    ? { valid: 320, neutral: 350, invalid: 400, note: '短 SOA (< 300ms)：有效线索显著快于中性基线（促进效应 = 30ms），无效线索显著慢于基线（代价/阻碍效应 = 50ms）。' }
    : { valid: 375, neutral: 345, invalid: 340, note: '长 SOA (> 300ms 外源性线索)：注意转移后出现“返回抑制 (Inhibition of Return, IOR)”——有效位置反应时反而变慢（375ms > 345ms），防止反复搜索已探索位置！' };

  return (
    <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-paper)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h4 className="font-bold text-sm">Posner 空间线索范式：促进效应 vs. 代价 vs. 返回抑制 (IOR)</h4>
          <p className="text-xs text-[var(--text-muted)]">切换线索—靶子时间间隔（SOA），直观对比以中性线索（Neutral）为基线的反转</p>
        </div>
        <div className="flex gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setSoa('short')}
            className={`px-3 py-1 rounded-lg border cursor-pointer ${soa === 'short' ? 'bg-[var(--accent-blue)] text-white border-[var(--accent-blue)]' : 'border-[var(--border-soft)] bg-[var(--bg-card)]'}`}
          >
            短 SOA（~100ms 促进/代价）
          </button>
          <button
            type="button"
            onClick={() => setSoa('long')}
            className={`px-3 py-1 rounded-lg border cursor-pointer ${soa === 'long' ? 'bg-[var(--accent-blue)] text-white border-[var(--accent-blue)]' : 'border-[var(--border-soft)] bg-[var(--bg-card)]'}`}
          >
            长 SOA（~600ms 返回抑制 IOR）
          </button>
        </div>
      </div>

      <div className="space-y-2.5 bg-[var(--bg-card)] p-3 rounded-lg border border-[var(--border-soft)] tabular-nums text-xs">
        {[
          { label: '有效线索 Valid', rt: data.valid, color: 'bg-[var(--accent-emerald)]' },
          { label: '中性基线 Neutral', rt: data.neutral, color: 'bg-[var(--accent-blue)]' },
          { label: '无效线索 Invalid', rt: data.invalid, color: 'bg-[var(--accent-terra)]' },
        ].map((row) => (
          <div key={row.label} className="flex items-center gap-3">
            <div className="w-32 shrink-0 font-medium">{row.label}</div>
            <div className="flex-1 h-5 bg-[var(--bg-subtle)] rounded overflow-hidden">
              <div className={`h-full ${row.color} transition-all duration-300`} style={{ width: `${(row.rt / 450) * 100}%` }} />
            </div>
            <div className="w-16 text-right font-bold">{row.rt} ms</div>
          </div>
        ))}
      </div>
      <div className="mt-2.5 text-xs p-2.5 rounded-lg bg-[var(--accent-blue-soft)] text-[var(--accent-blue)]">
        {data.note}
      </div>
    </div>
  );
};
