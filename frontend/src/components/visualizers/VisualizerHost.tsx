import React, { useState } from 'react';
import { CheckCircle2, Compass } from 'lucide-react';
import { IrtSimulator } from './IrtSimulator';
import { NormalScaleRuler } from './NormalScaleRuler';
import { ReliabilityCalcViz } from './ReliabilityCalcViz';
import { PosnerCueingViz } from './PosnerCueingViz';
import { AttentionModelsViz } from './AttentionModelsViz';
import { SerialPositionViz } from './SerialPositionViz';
import { LateralInhibitionViz } from './LateralInhibitionViz';
import { DevDesignsMatrix } from './DevDesignsMatrix';
import { SusceptibilityChart } from './SusceptibilityChart';
import { DevTimelineViz } from './DevTimelineViz';
import { InfantParadigmTree } from './InfantParadigmTree';
import { useToast } from '../Toast';

const CHALLENGES: Record<string, { task: string; takeaway: string }> = {
  IrtSimulator: {
    task: '动手把区分度 a 拉到 2.0 以上、猜测参数 c 调到 0.25（四选一盲猜），观察项目信息量曲线 I(θ) 在哪个位置达到最高点？',
    takeaway: '答案：当 θ ≈ b（难度与能力匹配）时信息量最大，斜率 a 越大信息峰值越尖锐，猜测 c 抬高下渐近线导致低能力处仍可能蒙对。',
  },
  NormalScaleRuler: {
    task: '把 Z 分数拖到 +1.00，确认对应的 T 分数、离差智商（WDIQ）以及超过该分数的人数比例分别是多少？',
    takeaway: '答案：Z=+1 对应 T=60、WDIQ=115、百分等级≈84.13%，约 15.87% 的人超过他（2024-2025 心理测量原题！）。',
  },
  ReliabilityCalcViz: {
    task: '将分半相关调至 0.60、标准差 S=12，核对斯皮尔曼-布朗校正全测信度与 SEM 测量标准误。',
    takeaway: '答案：r_XX = 2×0.60/1.60 = 0.75，SEM = 12×√(1-0.75) = 6.0，95% 置信区间为 X ± 1.96×6。',
  },
  PosnerCueingViz: {
    task: '切换到外源性线索并把 SOA 拉到 >300ms，观察有效线索与无效线索反应时为何发生大小反转？',
    takeaway: '答案：发生返回抑制 (Inhibition of Return, IOR)——注意曾自动移向提示处又移开，系统抑制注意再次返回刚探索过的位置，利于视觉搜索。',
  },
  AttentionModelsViz: {
    task: '依次切换「早期选择 / 衰减 / 晚期选择 / 知觉负荷」，比较哪种模型能同时解释“鸡尾酒会效应”与“高负荷屏蔽干扰”？',
    takeaway: '答案：知觉负荷理论用资源剩余量统一早晚之争——高负荷呈早期选择，低负荷呈晚期选择。',
  },
  SerialPositionViz: {
    task: '开启「延迟干扰任务（倒数减 3）」开关，观察首因效应和近因效应哪一个迅速消失？',
    takeaway: '答案：近因效应（依赖短时记忆）消失，首因效应（已复述进入长时记忆）完好保留，构成双存储模型的经典双重分离证据。',
  },
  LateralInhibitionViz: {
    task: '对比明暗交界两侧的净神经输出值，找出为什么人眼会在亮暗交界看到更亮的亮带和更暗的暗带（马赫带）？',
    takeaway: '答案：亮侧边缘受到的来自暗侧邻居的侧抑制更少（净输出更高→更亮），暗侧边缘受到来自亮侧邻居的强抑制（净输出更低→更暗）。',
  },
  DevDesignsMatrix: {
    task: '切换「横断 / 纵向 / 序列设计」，找出哪种设计能把“年龄变化”与“同辈效应 (Cohort Effect)”彻底剥离？',
    takeaway: '答案：序列设计 (Sequential Design) 同时追踪多个出生队列，通过斜线对比同一测量年份与同一年龄组剥离同辈效应。',
  },
  SusceptibilityChart: {
    task: '切换「素质-压力模型」与「差别易感性模型」，注意观察高易感个体在“积极优质环境”下的斜线是否发生 X 型交叉反超？',
    takeaway: '答案：差别易感性（兰花儿童）呈 X 型交叉——坏环境最差、好环境最好；而素质-压力模型只表现坏环境的单向脆弱。',
  },
  DevTimelineViz: {
    task: '点击产前「胚胎期（第3–8周）」与皮亚杰「前运算阶段（2–7岁）」，核对致畸最敏感期与中心化/自我中心特征。',
    takeaway: '答案：胚胎期是主要器官形成期，对致畸剂最敏感（结构畸形最高危）；前运算核心特征为自我中心、中心化、不守恒与泛灵论。',
  },
  InfantParadigmTree: {
    task: '沿着决策树回答「想测婴儿是否已具备客体永久性物理预期」，应该选用五大视觉范式中的哪一种？',
    takeaway: '答案：违背预期范式 (Violation of Expectation, VOE)——对比婴儿对“可能事件”与“不可能事件”的注视时间差异。',
  },
};

export const VisualizerHost: React.FC<{ widgetId: string | null }> = ({ widgetId }) => {
  const toast = useToast();
  const [revealed, setRevealed] = useState(false);

  if (!widgetId) return null;

  let viz: React.ReactNode = null;
  switch (widgetId) {
    case 'IrtSimulator': viz = <IrtSimulator />; break;
    case 'NormalScaleRuler': viz = <NormalScaleRuler />; break;
    case 'ReliabilityCalcViz': viz = <ReliabilityCalcViz />; break;
    case 'PosnerCueingViz': viz = <PosnerCueingViz />; break;
    case 'AttentionModelsViz': viz = <AttentionModelsViz />; break;
    case 'SerialPositionViz': viz = <SerialPositionViz />; break;
    case 'LateralInhibitionViz': viz = <LateralInhibitionViz />; break;
    case 'DevDesignsMatrix': viz = <DevDesignsMatrix />; break;
    case 'SusceptibilityChart': viz = <SusceptibilityChart />; break;
    case 'DevTimelineViz': viz = <DevTimelineViz />; break;
    case 'InfantParadigmTree': viz = <InfantParadigmTree />; break;
    default: return null;
  }

  const ch = CHALLENGES[widgetId];

  return (
    <div className="space-y-4">
      {viz}
      {ch && (
        <div
          className="p-4 rounded-2xl border text-xs space-y-2"
          style={{ background: 'var(--zone-tint)', borderColor: 'var(--line-mid)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold flex items-center gap-1.5" style={{ color: 'var(--zone-deep)' }}>
              <Compass className="w-4 h-4" />
              图上动手探究挑战（Brilliant 交互自测）
            </span>
            <button
              type="button"
              onClick={() => {
                setRevealed((r) => !r);
                if (!revealed) toast('已完成交互图解探究！', 'ok');
              }}
              className="px-3 py-1 rounded-full font-semibold cursor-pointer inline-flex items-center gap-1"
              style={{ background: 'var(--zone-deep)', color: 'var(--dio-white)' }}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {revealed ? '收起结论' : '动手调完，核对考场结论'}
            </button>
          </div>
          <div className="text-[var(--text)] leading-relaxed">{ch.task}</div>
          {revealed && (
            <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[var(--text-secondary)] leading-relaxed animate-rise">
              {ch.takeaway}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
