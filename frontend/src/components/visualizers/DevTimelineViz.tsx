import React, { useState } from 'react';

const PRENATAL = [
  { name: '受精卵期 (Zygotic, 0–2周)', desc: '受精→卵裂→囊胚着床。遇致畸因素呈“全或无 (all-or-none)”效应：要么自然流产，要么完全正常存活。' },
  { name: '胚胎期 (Embryonic, 2–8周)', desc: '细胞迁移、分化、凋亡，几乎所有主要器官雏形形成。是重大结构畸形的最高敏感期！（如沙利度胺：34–38天缺耳，38–46天缺臂）' },
  { name: '胎儿期 (Fetal, 9周–出生)', desc: '器官进一步成熟、体积增大、感官发育（触觉50天→前庭100天→听觉5月→视觉）。致畸较少致重大结构畸形，主要损害功能（如智力/感官）。' },
];

const PIAGET = [
  { name: '感知运动阶段 (0–2岁)', desc: '靠感觉与动作认识世界；核心成就是“客体永久性 (Object Permanence)”与摆脱 A 非 B 错误。' },
  { name: '前运算阶段 (2–7岁)', desc: '表征思维萌芽但尚未可逆：自我中心（三山实验）、思维中心化（只看高度不看宽度）→ 守恒失败、泛灵论、类包含困难。' },
  { name: '具体运算阶段 (7–11岁)', desc: '掌握去中心化、可逆性与守恒（数量→物质→长度→面积→重量→体积，呈现“水平参差”），但依赖具体事物支持。' },
  { name: '形式运算阶段 (11岁+)', desc: '具备抽象逻辑与假设-演绎推理（钟摆实验）；伴随青少年第二次自我中心：假想观众 & 个人神话。' },
];

export const DevTimelineViz: React.FC = () => {
  const [tab, setTab] = useState<'prenatal' | 'piaget'>('prenatal');
  const [idx, setIdx] = useState(1);
  const items = tab === 'prenatal' ? PRENATAL : PIAGET;
  const cur = items[Math.min(idx, items.length - 1)];

  return (
    <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-paper)] p-4">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
        <h4 className="font-bold text-sm">关键发展时间轴：产前致畸敏感期 & 皮亚杰四阶段</h4>
        <div className="flex gap-1.5 text-xs">
          <button type="button" onClick={() => { setTab('prenatal'); setIdx(1); }} className={`px-2.5 py-1 rounded-lg border cursor-pointer ${tab === 'prenatal' ? 'bg-[var(--accent-blue)] text-white border-[var(--accent-blue)]' : 'bg-[var(--bg-card)] border-[var(--border-soft)]'}`}>产前发育三阶段</button>
          <button type="button" onClick={() => { setTab('piaget'); setIdx(1); }} className={`px-2.5 py-1 rounded-lg border cursor-pointer ${tab === 'piaget' ? 'bg-[var(--accent-blue)] text-white border-[var(--accent-blue)]' : 'bg-[var(--bg-card)] border-[var(--border-soft)]'}`}>皮亚杰四阶段</button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-2 mb-3">
        {items.map((it, i) => (
          <button
            key={it.name}
            type="button"
            onClick={() => setIdx(i)}
            className={`p-2 rounded-lg text-left text-xs border cursor-pointer transition-colors ${idx === i ? 'bg-[var(--accent-blue-soft)] border-[var(--accent-blue)] text-[var(--accent-blue)] font-bold' : 'bg-[var(--bg-card)] border-[var(--border-soft)]'}`}
          >
            {it.name}
          </button>
        ))}
      </div>

      <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-soft)] text-xs">
        <div className="font-bold text-sm mb-1">{cur.name}</div>
        <div>{cur.desc}</div>
      </div>
    </div>
  );
};
