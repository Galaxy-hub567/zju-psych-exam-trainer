import React, { useState } from 'react';

const MODELS = [
  {
    id: 'broadbent',
    name: '早期选择模型 (Broadbent, 1958)',
    bottleneck: '物理特征分析之后、语义识别之前（全或无过滤器）',
    unattended: '非追随耳信息被彻底阻断，只保留物理特征（男女声/音调），语义完全无法进入识别。',
    evidence: '支持：双耳分听大部分被试记不住非追随耳词义。反驳：莫里“鸡尾酒会效应”（听到自己名字会突破）。',
    filterPos: 1,
  },
  {
    id: 'treisman',
    name: '衰减模型 (Treisman, 1960)',
    bottleneck: '物理特征后进行“衰减”而非彻底阻断',
    unattended: '非追随耳信号只是强度减弱；若该词在心理词典中激活阈限极低（如自己名字、上下文高度契合词），仍可被识别！',
    evidence: '支持：语境切换实验（追随耳语义突然跳到非追随耳，被试短暂跟读过去）。',
    filterPos: 1,
  },
  {
    id: 'deutsch',
    name: '晚期选择模型 (Deutsch & Deutsch, 1963)',
    bottleneck: '所有信息均完成语义识别后，在“反应选择/进入意识”前才筛选',
    unattended: '追随与非追随耳信息都自动完成语义激活，瓶颈在工作记忆容量与反应输出端。',
    evidence: '支持：McKay (1973) 无意识词启动消歧实验（非追随耳呈“river/money”影响追随耳“bank”理解）。',
    filterPos: 2,
  },
  {
    id: 'lavie',
    name: '知觉负荷理论 (Lavie, 1995)',
    bottleneck: '动态折衷：取决于当前任务占用的知觉负荷高低',
    unattended: '低知觉负荷时剩余资源自动溢出，分心物必然被加工（呈现晚期选择）；高知觉负荷耗尽资源，分心物被早早阻断（呈现早期选择）。',
    evidence: '统一了早/晚期选择之争！注意：高“工作记忆负荷”反而削弱抑制控制，使分心干扰增大（与知觉负荷相反）。',
    filterPos: 3,
  },
];

export const AttentionModelsViz: React.FC = () => {
  const [sel, setSel] = useState(MODELS[0].id);
  const cur = MODELS.find((m) => m.id === sel) || MODELS[0];

  return (
    <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-paper)] p-4">
      <h4 className="font-bold text-sm mb-2">选择性注意四大经典模型交互对比图</h4>
      <div className="flex flex-wrap gap-1.5 mb-3">
        {MODELS.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setSel(m.id)}
            className={`px-2.5 py-1 rounded-lg text-xs border cursor-pointer ${sel === m.id ? 'bg-[var(--accent-blue)] text-white border-[var(--accent-blue)]' : 'bg-[var(--bg-card)] border-[var(--border-soft)]'}`}
          >
            {m.name.split(' ')[0]}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-4 gap-2 text-center text-xs mb-3">
        {['1. 感官输入', '2. 物理特征 / 过滤器', '3. 语义识别', '4. 意识与反应选择'].map((stage, idx) => {
          const isBottleneck = (cur.filterPos === 1 && idx === 1) || (cur.filterPos === 2 && idx === 3) || (cur.filterPos === 3 && (idx === 1 || idx === 3));
          return (
            <div
              key={stage}
              className={`p-2 rounded-lg border ${isBottleneck ? 'border-[var(--accent-terra)] bg-[var(--accent-terra-soft)] text-[var(--accent-terra)] font-bold' : 'border-[var(--border-soft)] bg-[var(--bg-card)]'}`}
            >
              <div>{stage}</div>
              {isBottleneck && <div className="text-[10px] mt-0.5">▼ 瓶颈位置</div>}
            </div>
          );
        })}
      </div>

      <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-soft)] text-xs space-y-1.5">
        <div><strong>瓶颈机制：</strong>{cur.bottleneck}</div>
        <div><strong>非注意通道命运：</strong>{cur.unattended}</div>
        <div className="text-[var(--text-muted)]"><strong>关键证据与考法：</strong>{cur.evidence}</div>
      </div>
    </div>
  );
};
