import React, { useMemo, useState } from 'react';
import { BookMarked, FlaskConical, Printer, ShieldAlert, Sigma, Star, Trash2 } from 'lucide-react';
import { api } from '../api';
import { MathText } from '../components/MathText';
import { useToast } from '../components/Toast';
import type { CheatSheetsData, CourseItem, CourseName, GlossaryTerm, StarredItem } from '../types';

interface CheatSheetViewProps {
  courses?: CourseItem[];
  data: CheatSheetsData | null;
  stars: StarredItem[];
  glossary: GlossaryTerm[];
  onRefreshStars: () => void;
}

const DEFAULT_COURSES: CourseName[] = ['认知心理学', '发展心理学', '心理测量'];

export const CheatSheetView: React.FC<CheatSheetViewProps> = ({ courses = [], data, stars, glossary, onRefreshStars }) => {
  const toast = useToast();
  const courseList = useMemo<('全部' | CourseName)[]>(
    () => ['全部', ...(courses.length > 0 ? courses.map((c) => c.name) : DEFAULT_COURSES)],
    [courses]
  );
  const [course, setCourse] = useState<'全部' | CourseName>('全部');
  const [maskDefs, setMaskDefs] = useState(false);

  const formulas = useMemo(
    () => (data?.formulas || []).filter((f) => course === '全部' || f.course === course),
    [data, course]
  );
  const paradigms = useMemo(
    () => (data?.paradigms || []).filter((p) => course === '全部' || p.course === course),
    [data, course]
  );
  const rules = useMemo(
    () => (data?.exam_rules || []).filter((r) => course === '全部' || r.course === course),
    [data, course]
  );
  const defs = useMemo(
    () => (data?.key_definitions || []).filter((d) => course === '全部' || d.course === course),
    [data, course]
  );
  const filteredStars = useMemo(
    () => stars.filter((s) => course === '全部' || s.course === course),
    [stars, course]
  );

  const removeStar = async (item: StarredItem) => {
    await api.toggleStar({
      item_type: item.item_type,
      item_id: item.item_id,
      course: item.course,
      title: item.title,
      snippet: item.snippet,
    });
    toast('已从考前急救清单移除', 'info');
    onRefreshStars();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] flex flex-wrap items-center justify-between gap-4 print:border-0 print:shadow-none print:p-0">
        <div>
          <h1 className="text-xl font-bold text-[var(--text)] flex items-center gap-2" style={{ fontFamily: 'var(--font-display)' }}>
            <BookMarked className="w-5 h-5" style={{ color: 'var(--dio-coral-deep)' }} />
            考前 2 小时一页纸急救小抄（A4 可打印）
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            汇总三科全部必背公式、16 个高频实验范式、查一畅/2022-RV 学长高频名解与你收藏的星标急救项。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {courseList.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCourse(c)}
              className="px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer"
              style={
                course === c
                  ? { background: 'var(--dio-coral-deep)', borderColor: 'var(--dio-coral-deep)', color: 'var(--dio-white)' }
                  : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
              }
            >
              {c}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setMaskDefs((m) => !m)}
            className="px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer"
            style={
              maskDefs
                ? { background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)', color: 'var(--dio-amber-deep)' }
                : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
            }
          >
            {maskDefs ? '👁 显示名解释义' : '🙈 遮罩自测名解'}
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="dh-btn !min-h-[36px] !px-4 !text-xs"
            style={{ background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }}
          >
            <Printer className="w-3.5 h-3.5" />
            打印 / 导出 A4 PDF
          </button>
        </div>
      </div>

      {/* Starred Cram List */}
      {filteredStars.length > 0 && (
        <section className="rounded-[22px] border p-5 space-y-3" style={{ background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)' }}>
          <h2 className="text-sm font-bold flex items-center gap-1.5" style={{ color: 'var(--dio-amber-deep)' }}>
            <Star className="w-4 h-4 fill-current" /> 我的星标考前急救清单（{filteredStars.length} 项）
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {filteredStars.map((st) => (
              <div
                key={`${st.item_type}-${st.item_id}`}
                className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex items-start justify-between gap-2 text-xs"
              >
                <div>
                  <div className="font-bold text-[var(--text)]">
                    [{st.course}] {st.title}
                  </div>
                  {st.snippet && <div className="text-[var(--text-secondary)] mt-1 line-clamp-2">{st.snippet}</div>}
                </div>
                <button
                  type="button"
                  onClick={() => removeStar(st)}
                  className="p-1 text-[var(--text-muted)] hover:text-red-600 cursor-pointer print:hidden"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Exam Iron Rules */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {rules.map((r, i) => (
          <div
            key={i}
            className="rounded-2xl border p-4 space-y-1.5"
            style={{ background: 'var(--dio-coral-tint)', borderColor: 'var(--line-mid)' }}
          >
            <div className="text-xs font-bold flex items-center gap-1.5" style={{ color: 'var(--dio-coral-deep)' }}>
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                [{r.course}] {r.title}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{r.detail}</p>
          </div>
        ))}
      </section>

      {/* Core Formulas */}
      {formulas.length > 0 && (
        <section className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-4">
          <h2 className="text-base font-bold text-[var(--text)] flex items-center gap-2">
            <Sigma className="w-4 h-4" style={{ color: 'var(--dio-sky-deep)' }} />
            核心公式速查卡（{formulas.length} 条）
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {formulas.map((f, idx) => (
              <div key={idx} className="p-4 rounded-2xl border border-[var(--line)] bg-[var(--bg-soft)] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[var(--text)]">{f.name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[10px] text-[var(--text-muted)]">
                    {f.course}
                  </span>
                </div>
                <div className="py-1 overflow-x-auto text-[var(--text)]">
                  <MathText text={`$$${f.latex}$$`} />
                </div>
                <div className="text-xs text-[var(--text-secondary)] leading-relaxed">{f.note}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* High-Yield Experimental Paradigms */}
      {paradigms.length > 0 && (
        <section className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-4">
          <h2 className="text-base font-bold text-[var(--text)] flex items-center gap-2">
            <FlaskConical className="w-4 h-4" style={{ color: 'var(--dio-mint-deep)' }} />
            高频实验范式一页对照表（{paradigms.length} 个）
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--line-mid)] text-[var(--text-muted)]">
                  <th className="py-2 pr-3 font-semibold">实验范式</th>
                  <th className="py-2 px-3 font-semibold">测什么（核心构念）</th>
                  <th className="py-2 pl-3 font-semibold">经典结果与考场必写结论</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {paradigms.map((p, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 pr-3 font-semibold text-[var(--text)] align-top whitespace-nowrap">
                      <div>{p.name}</div>
                      <span className="text-[10px] font-normal text-[var(--text-muted)]">{p.course}</span>
                    </td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)] align-top">{p.measures}</td>
                    <td className="py-2.5 pl-3 text-[var(--text-secondary)] align-top">{p.key_result}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Senior High-Yield Bilingual Definitions */}
      <section className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-4">
        <h2 className="text-base font-bold text-[var(--text)]">必背双语核心名词解释速览（{defs.length} 条）</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {defs.map((d, idx) => (
            <div key={idx} className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-soft)] text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[var(--text)]">
                  {d.zh} {d.abbr ? `(${d.abbr})` : ''}
                </strong>
                <span className="font-mono text-[10px] text-[var(--text-muted)] truncate max-w-[45%]">{d.en}</span>
              </div>
              <div
                className={`text-[var(--text-secondary)] leading-relaxed transition ${
                  maskDefs ? 'blur-xs hover:blur-none select-none cursor-pointer' : ''
                }`}
                title={maskDefs ? '悬停查看释义' : undefined}
              >
                <MathText text={d.plain_def} glossary={glossary} />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
