import React, { useState } from 'react';

export const SusceptibilityChart: React.FC = () => {
  const [model, setModel] = useState<'diathesis' | 'differential'>('differential');
  const [env, setEnv] = useState(0.8); // 0=adversity, 1=supportive

  const sensitiveScore = model === 'diathesis' ? 20 + env * 55 : 15 + env * 80;
  const resilientScore = 50 + env * 25;

  const W = 400;
  const H = 160;
  const toX = (e: number) => 40 + e * (W - 70);
  const toY = (s: number) => H - 24 - (s / 100) * (H - 42);

  const sensY0 = model === 'diathesis' ? 20 : 15;
  const sensY1 = model === 'diathesis' ? 75 : 95;

  return (
    <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-paper)] p-4">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
        <div>
          <h4 className="font-bold text-sm">素质—压力模型 vs. 差别易感性模型（X 型交叉）对比</h4>
          <p className="text-xs text-[var(--text-muted)]">高敏感儿童并非“纯脆弱”，在支持性环境中可产生完全不同的发展轨迹</p>
        </div>
        <div className="flex gap-1.5 text-xs">
          <button type="button" onClick={() => setModel('diathesis')} className={`px-2.5 py-1 rounded-lg border cursor-pointer ${model === 'diathesis' ? 'bg-[var(--accent-blue)] text-white border-[var(--accent-blue)]' : 'bg-[var(--bg-card)] border-[var(--border-soft)]'}`}>素质—压力模型</button>
          <button type="button" onClick={() => setModel('differential')} className={`px-2.5 py-1 rounded-lg border cursor-pointer ${model === 'differential' ? 'bg-[var(--accent-blue)] text-white border-[var(--accent-blue)]' : 'bg-[var(--bg-card)] border-[var(--border-soft)]'}`}>差别易感性 (X型)</button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto bg-[var(--bg-card)] rounded-lg border border-[var(--border-soft)]">
          <line x1={toX(0)} y1={toY(50)} x2={toX(1)} y2={toY(75)} stroke="var(--accent-blue)" strokeWidth="2.5" />
          <line x1={toX(0)} y1={toY(sensY0)} x2={toX(1)} y2={toY(sensY1)} stroke="var(--accent-terra)" strokeWidth="2.5" />
          <line x1={toX(env)} y1={12} x2={toX(env)} y2={H - 24} stroke="var(--text-muted)" strokeDasharray="3 3" />
          <circle cx={toX(env)} cy={toY(resilientScore)} r="4" fill="var(--accent-blue)" />
          <circle cx={toX(env)} cy={toY(sensitiveScore)} r="4" fill="var(--accent-terra)" />
          <text x={toX(0)} y={H - 8} fontSize="10" fill="var(--text-muted)">逆境/消极教养</text>
          <text x={toX(1)} y={H - 8} textAnchor="end" fontSize="10" fill="var(--text-muted)">支持性优良环境</text>
        </svg>

        <div className="text-xs space-y-2 tabular-nums">
          <label className="block">
            <div className="flex justify-between mb-1"><span>环境支持度</span><strong>{Math.round(env * 100)}%</strong></div>
            <input type="range" min="0" max="1" step="0.05" value={env} onChange={(e) => setEnv(Number(e.target.value))} className="w-full accent-[var(--accent-blue)]" />
          </label>
          <div className="p-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-soft)] space-y-1">
            <div><span className="inline-block w-2.5 h-2.5 rounded-full bg-[var(--accent-terra)] mr-1.5" />高敏感/反应性儿童：<strong>{sensitiveScore.toFixed(0)}</strong></div>
            <div><span className="inline-block w-2.5 h-2.5 rounded-full bg-[var(--accent-blue)] mr-1.5" />低敏感/弹性儿童：<strong>{resilientScore.toFixed(0)}</strong></div>
          </div>
          <p className="text-[var(--text-muted)]">
            {model === 'differential'
              ? '差别易感性呈“X 型交叉”：高敏感是“高可塑性双刃剑”，顺境中会显著反超弹性儿！'
              : '素质—压力模型：高敏感纯属负性风险因素，顺境中最多追平弹性儿，不会反超。'}
          </p>
        </div>
      </div>
    </div>
  );
};
