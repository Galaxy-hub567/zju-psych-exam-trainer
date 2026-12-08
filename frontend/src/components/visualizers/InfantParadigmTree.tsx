import React, { useState } from 'react';

export const InfantParadigmTree: React.FC = () => {
  const [goal, setGoal] = useState<'single_thresh' | 'group_diff' | 'preference' | 'habituation' | 'voe'>('single_thresh');

  const map = {
    single_thresh: {
      paradigm: '迫选偏好注视法 (Forced-Choice Preferential Looking, FPL)',
      how: '刺激强度/空间频率渐弱（如灰板 vs 黑白条纹），盲测观察者通过小孔判断单名婴儿视线。正确率从 100% 跌至 50% 随机猜测处即为该婴儿的感知觉阈限！',
      trap: '全课程唯一能测“单个婴儿”感知觉极限的方法！',
    },
    group_diff: {
      paradigm: '偏好注视法 (PL) / 跨通道偏好注视 (Cross-Modal PL)',
      how: '同时呈左右两刺激，统计“一组婴儿”平均注视哪侧更久。若整合视觉+听觉/本体感觉（如黏黏手套、音画匹配），则为跨通道 PL。',
      trap: '只能群体推断，不能下结论“婴儿喜欢某图”（第 11 讲错误率 73% 高频陷阱！）',
    },
    preference: {
      paradigm: '操作性条件反射转头法 / 非营养性吮吸（+ 轭式控制组）',
      how: '婴儿主动转头或调节吮吸频率以触发“妈妈语”或母语故事播放，动作频率因强化而飙升（如 Fernald 1985）。',
      trap: '证明婴儿“主观喜欢/偏好听”或“环境掌控感”必须用操作性条件反射，而非 PL！',
    },
    habituation: {
      paradigm: '视觉/听觉习惯化—去习惯化 (Habituation / Dishabituation)',
      how: '重复呈现恒定刺激至注视/心率降至基线 50% 以下（达标），随后换新刺激看反应是否回升。',
      trap: '去习惯化仅证明“能分辨新旧”，绝对不代表婴儿感到“惊讶”！',
    },
    voe: {
      paradigm: '预期违背范式 (Violation of Expectation, VOE)',
      how: '仅做 1–2 次短暂熟悉，直接对比违背物理/社会常识的“不可能事件”（如 Wynn 1+1=1、Onishi 15月错误信念）与“可能事件”。',
      trap: '不依赖现场长时间习惯化，而是利用婴儿已有先天或日常核心知识预期。',
    },
  };

  const cur = map[goal];

  return (
    <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-paper)] p-4">
      <h4 className="font-bold text-sm mb-2">婴儿研究五大经典范式考场一键判别决策树</h4>
      <div className="flex flex-wrap gap-1.5 mb-3 text-xs">
        {[
          ['single_thresh', '测单个婴儿极限阈值'],
          ['group_diff', '测群体能否分辨 / 跨通道'],
          ['preference', '测婴儿是否真“喜欢”某刺激'],
          ['habituation', '重复衰减后换新刺激回升'],
          ['voe', '直接看“不可能事件”'],
        ].map(([id, lbl]) => (
          <button
            key={id}
            type="button"
            onClick={() => setGoal(id as typeof goal)}
            className={`px-2.5 py-1 rounded-lg border cursor-pointer ${goal === id ? 'bg-[var(--accent-blue)] text-white border-[var(--accent-blue)]' : 'bg-[var(--bg-card)] border-[var(--border-soft)]'}`}
          >
            {lbl}
          </button>
        ))}
      </div>

      <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-soft)] text-xs space-y-1.5">
        <div className="font-bold text-sm text-[var(--accent-blue)]">{cur.paradigm}</div>
        <div><strong>实验逻辑：</strong>{cur.how}</div>
        <div className="p-2 rounded bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]">
          <strong>考场必防陷阱：</strong>{cur.trap}
        </div>
      </div>
    </div>
  );
};
