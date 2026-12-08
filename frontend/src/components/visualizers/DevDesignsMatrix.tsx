import React, { useState } from 'react';

export const DevDesignsMatrix: React.FC = () => {
  const [design, setDesign] = useState<'longitudinal' | 'cross' | 'sequential'>('sequential');
  const cohorts = ['2015 出生群组', '2020 出生群组', '2025 出生群组'];
  const years = ['2025年', '2030年', '2035年'];

  const isHighlighted = (r: number, c: number) => {
    if (design === 'longitudinal') return r === 0;
    if (design === 'cross') return c === 1;
    return (r === 0 && c <= 1) || (r === 1 && c >= 1);
  };

  const info = {
    longitudinal: '纵向设计（Longitudinal）：同一群组在不同年份反复追踪（横向同一行）。优点：看清真实个体发展轨迹；缺点：耗时耗钱、被试流失、有练习效应且无法分离“时代/历史变化”。',
    cross: '横断设计（Cross-sectional）：同一年份测不同年龄组（纵向同一列）。优点：省时省力；缺点：混淆“年龄效应”与“同辈效应/队列效应（Cohort Effect）”（不同年代出生的人成长环境不同）！',
    sequential: '聚合交叉/序列设计（Sequential）：同时追踪多个出生群组（横看是多个纵向 + 竖看是多年横断 + 斜对角线控制同龄比较不同出生年代），唯一能精准剥离“同辈效应”与“年龄效应”的设计！',
  };

  return (
    <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-paper)] p-4">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
        <h4 className="font-bold text-sm">发展心理学三大研究设计（纵向 / 横断 / 序列）交互矩阵</h4>
        <div className="flex gap-1.5 text-xs">
          {[
            ['longitudinal', '纵向 (同行追踪)'],
            ['cross', '横断 (同列比较)'],
            ['sequential', '序列/聚合交叉 (斜线剥离)'],
          ].map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              onClick={() => setDesign(id as typeof design)}
              className={`px-2.5 py-1 rounded-lg border cursor-pointer ${design === id ? 'bg-[var(--accent-blue)] text-white border-[var(--accent-blue)]' : 'bg-[var(--bg-card)] border-[var(--border-soft)]'}`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      <table className="w-full text-xs border-collapse mb-2 tabular-nums">
        <thead>
          <tr>
            <th className="p-2 border border-[var(--border-soft)] bg-[var(--bg-subtle)] text-left">出生群组 (Cohort)</th>
            {years.map((y) => (
              <th key={y} className="p-2 border border-[var(--border-soft)] bg-[var(--bg-subtle)]">{y} 测试</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cohorts.map((coh, r) => (
            <tr key={coh}>
              <td className="p-2 border border-[var(--border-soft)] font-medium bg-[var(--bg-card)]">{coh}</td>
              {years.map((_, c) => {
                const age = (2 - r) * 5 + c * 5;
                const hi = isHighlighted(r, c);
                return (
                  <td
                    key={c}
                    className={`p-2 border border-[var(--border-soft)] text-center transition-colors ${hi ? 'bg-[var(--accent-blue-soft)] text-[var(--accent-blue)] font-bold' : 'bg-[var(--bg-card)] text-[var(--text-muted)]'}`}
                  >
                    {age} 岁
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-[var(--text-ink)]">{info[design]}</p>
    </div>
  );
};
