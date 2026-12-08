import React, { useState } from 'react';

export const IrtSimulator: React.FC = () => {
  const [a, setA] = useState(1.2); // discrimination
  const [b, setB] = useState(0.0); // difficulty
  const [c, setC] = useState(0.2); // guessing
  const [theta, setTheta] = useState(0.0);

  const prob = (th: number) => c + (1 - c) / (1 + Math.exp(-1.7 * a * (th - b)));
  const info = (th: number) => {
    const p = prob(th);
    const q = 1 - p;
    if (p <= c + 0.0001 || q <= 0.0001) return 0;
    const d = 1.7 * a * ((p - c) / (1 - c));
    return (d * d * q) / p;
  };

  const W = 460;
  const H = 210;
  const pad = { l: 42, r: 16, t: 16, b: 28 };
  const pw = W - pad.l - pad.r;
  const ph = H - pad.t - pad.b;
  const toX = (th: number) => pad.l + ((th + 3) / 6) * pw;
  const toY = (p: number) => pad.t + (1 - p) * ph;

  const pts: string[] = [];
  const infoPts: string[] = [];
  for (let i = 0; i <= 60; i++) {
    const th = -3 + (i / 60) * 6;
    pts.push(`${i === 0 ? 'M' : 'L'}${toX(th).toFixed(1)},${toY(prob(th)).toFixed(1)}`);
    const iv = Math.min(1.0, info(th) / 2.0);
    infoPts.push(`${i === 0 ? 'M' : 'L'}${toX(th).toFixed(1)},${toY(iv).toFixed(1)}`);
  }

  const pCur = prob(theta);
  const pInflection = c + (1 - c) / 2;

  return (
    <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-paper)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h4 className="font-bold text-sm">IRT 1PL / 2PL / 3PL 项目特征曲线（ICC）交互模拟器</h4>
          <p className="text-xs text-[var(--text-muted)]">拖动区分度 a、难度 b、猜测度 c，观察 S 型曲线与信息函数如何分离“题目参数”与“被试能力 θ”</p>
        </div>
        <div className="flex gap-1.5 text-xs">
          <button type="button" onClick={() => { setA(1.0); setB(0); setC(0); }} className="px-2 py-1 rounded border border-[var(--border-soft)] hover:bg-[var(--bg-subtle)] cursor-pointer">Rasch (1PL)</button>
          <button type="button" onClick={() => { setA(1.8); setB(0.5); setC(0); }} className="px-2 py-1 rounded border border-[var(--border-soft)] hover:bg-[var(--bg-subtle)] cursor-pointer">2PL</button>
          <button type="button" onClick={() => { setA(1.5); setB(0.5); setC(0.25); }} className="px-2 py-1 rounded border border-[var(--border-soft)] hover:bg-[var(--bg-subtle)] cursor-pointer">3PL (4选1)</button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto bg-[var(--surface)] rounded-xl border border-[var(--line)]">
          {[0, 0.25, 0.5, 0.75, 1].map((y) => (
            <g key={y}>
              <line x1={pad.l} y1={toY(y)} x2={W - pad.r} y2={toY(y)} stroke="var(--line)" strokeDasharray="3 3" />
              <text x={pad.l - 6} y={toY(y) + 4} textAnchor="end" fontSize="10" fill="var(--text-muted)">{y.toFixed(2)}</text>
            </g>
          ))}
          {[-3, -2, -1, 0, 1, 2, 3].map((x) => (
            <g key={x}>
              <line x1={toX(x)} y1={pad.t} x2={toX(x)} y2={H - pad.b} stroke="var(--line)" strokeDasharray="3 3" />
              <text x={toX(x)} y={H - 10} textAnchor="middle" fontSize="10" fill="var(--text-muted)">{x}</text>
            </g>
          ))}
          {/* Guessing asymptote */}
          {c > 0 && <line x1={pad.l} y1={toY(c)} x2={W - pad.r} y2={toY(c)} stroke="var(--dio-amber-deep)" strokeWidth="1.5" strokeDasharray="4 4" />}
          {/* Info curve */}
          <path d={infoPts.join(' ')} fill="none" stroke="var(--dio-mint-deep)" strokeWidth="1.8" strokeDasharray="5 3" />
          {/* ICC curve */}
          <path d={pts.join(' ')} fill="none" stroke="var(--dio-sky-deep)" strokeWidth="2.8" />
          {/* Difficulty b inflection point */}
          <circle cx={toX(b)} cy={toY(pInflection)} r="4.5" fill="var(--dio-amber-deep)" />
          {/* Current theta point */}
          <line x1={toX(theta)} y1={pad.t} x2={toX(theta)} y2={H - pad.b} stroke="var(--dio-coral-deep)" strokeWidth="1.2" />
          <circle cx={toX(theta)} cy={toY(pCur)} r="5" fill="var(--dio-coral-deep)" />
        </svg>

        <div className="space-y-2.5 text-xs tabular-nums">
          <label className="block">
            <div className="flex justify-between"><span>区分度 <i className="font-serif">a</i>（拐点斜率）</span><strong>{a.toFixed(2)}</strong></div>
            <input type="range" min="0.3" max="3.0" step="0.1" value={a} onChange={(e) => setA(Number(e.target.value))} className="w-full accent-[var(--dio-sky-deep)]" />
          </label>
          <label className="block">
            <div className="flex justify-between"><span>难度 <i className="font-serif">b</i>（拐点横坐标，越大越难）</span><strong>{b.toFixed(2)}</strong></div>
            <input type="range" min="-2.5" max="2.5" step="0.1" value={b} onChange={(e) => setB(Number(e.target.value))} className="w-full accent-[var(--dio-amber-deep)]" />
          </label>
          <label className="block">
            <div className="flex justify-between"><span>猜测参数 <i className="font-serif">c</i>（下渐近线）</span><strong>{c.toFixed(2)}</strong></div>
            <input type="range" min="0" max="0.4" step="0.05" value={c} onChange={(e) => setC(Number(e.target.value))} className="w-full accent-[var(--dio-amber-deep)]" />
          </label>
          <label className="block">
            <div className="flex justify-between"><span>被试能力 <i className="font-serif">θ</i></span><strong>{theta.toFixed(2)}</strong></div>
            <input type="range" min="-3" max="3" step="0.1" value={theta} onChange={(e) => setTheta(Number(e.target.value))} className="w-full accent-[var(--dio-coral-deep)]" />
          </label>
          <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--line)] space-y-1">
            <div>蓝线：答对概率 P(θ={theta.toFixed(1)}) = <strong style={{ color: 'var(--dio-sky-deep)' }}>{(pCur * 100).toFixed(1)}%</strong></div>
            <div>绿虚线：项目信息量 I(θ) = <strong style={{ color: 'var(--dio-mint-deep)' }}>{info(theta).toFixed(2)}</strong>（在 θ≈b 处信息量最大）</div>
          </div>
        </div>
      </div>
    </div>
  );
};
