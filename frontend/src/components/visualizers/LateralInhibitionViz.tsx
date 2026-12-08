import React, { useState } from 'react';

export const LateralInhibitionViz: React.FC = () => {
  const [inh, setInh] = useState(0.2); // lateral inhibition weight
  const inputs = [100, 100, 100, 20, 20, 20]; // bright left (100), dark right (20)
  const labels = ['A (亮内)', 'B (亮边界)', 'C (亮边缘!)', 'D (暗边缘!)', 'E (暗边界)', 'F (暗内)'];

  const outputs = inputs.map((inp, i) => {
    const left = i > 0 ? inputs[i - 1] : inp;
    const right = i < inputs.length - 1 ? inputs[i + 1] : inp;
    return Math.round(inp - inh * (left + right));
  });

  return (
    <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-paper)] p-4">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
        <div>
          <h4 className="font-bold text-sm">侧抑制（Lateral Inhibition）与马赫带定量计算演示</h4>
          <p className="text-xs text-[var(--text-muted)]">公式：最终反应 = 自身兴奋输入 - 抑制系数 × (左邻输入 + 右邻输入)</p>
        </div>
        <label className="text-xs flex items-center gap-2 tabular-nums">
          <span>侧抑制系数 w:</span>
          <input type="range" min="0" max="0.25" step="0.05" value={inh} onChange={(e) => setInh(Number(e.target.value))} className="accent-[var(--accent-blue)]" />
          <strong>{inh.toFixed(2)}</strong>
        </label>
      </div>

      <div className="grid grid-cols-6 gap-1.5 text-center text-xs tabular-nums">
        {inputs.map((inp, i) => (
          <div key={i} className="rounded-lg border border-[var(--border-soft)] overflow-hidden bg-[var(--bg-card)]">
            <div className="h-8 flex items-center justify-center font-bold" style={{ backgroundColor: inp === 100 ? '#cbd5e1' : '#334155', color: inp === 100 ? '#0f172a' : '#f8fafc' }}>
              输入 {inp}
            </div>
            <div className="p-1.5">
              <div className="text-[10px] text-[var(--text-muted)]">{labels[i]}</div>
              <div className={`text-sm font-bold ${i === 2 ? 'text-[var(--accent-emerald)]' : i === 3 ? 'text-[var(--accent-terra)]' : ''}`}>
                输出 {outputs[i]}
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs text-[var(--text-muted)] mt-2">
        当 w=0.20 时：亮区边缘 <strong>C ({outputs[2]}) &gt; B ({outputs[1]})</strong>（亮带更亮），暗区边缘 <strong>D ({outputs[3]}) &lt; E ({outputs[4]})</strong>（暗带更暗），这就是“马赫带”错觉的视网膜水平细胞侧抑制机制！
      </p>
    </div>
  );
};
