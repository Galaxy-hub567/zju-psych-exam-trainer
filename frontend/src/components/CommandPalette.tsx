import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Clock,
  Image as ImageIcon,
  Languages,
  Mic,
  Search,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  CourseName,
  GlossaryTerm,
  LastStudyPosition,
  MicroLesson,
  SlideItem,
  TranscriptSearchHit,
} from '../types';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  activeCourse: CourseName;
  lastPosition: LastStudyPosition | null;
  lessons: MicroLesson[];
  glossary: GlossaryTerm[];
  slides: SlideItem[];
  onSelectLesson: (course: string, topic: string) => void;
  onSelectTerm: (term: GlossaryTerm) => void;
  onSelectTranscriptHit: (hit: { id: string; course: string; sectionId?: string; highlight?: string }) => void;
  onResumeLast?: () => void;
}

type FlatItem =
  | { key: string; kind: 'resume'; label: string; sub: string; run: () => void }
  | { key: string; kind: 'lesson'; label: string; sub: string; run: () => void }
  | { key: string; kind: 'transcript'; label: string; sub: string; snippet: string; run: () => void }
  | { key: string; kind: 'term'; label: string; sub: string; run: () => void }
  | { key: string; kind: 'slide'; label: string; sub: string; run: () => void };

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  activeCourse,
  lastPosition,
  lessons,
  glossary,
  slides,
  onSelectLesson,
  onSelectTerm,
  onSelectTranscriptHit,
  onResumeLast,
}) => {
  const [query, setQuery] = useState('');
  const [scopeAll, setScopeAll] = useState(false);
  const [trHits, setTrHits] = useState<TranscriptSearchHit[]>([]);
  const [searchingTr, setSearchingTr] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setScopeAll(false);
      setTrHits([]);
      setActiveIdx(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  // Debounced cancellable transcript search across 54 lectures
  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setTrHits([]);
      setSearchingTr(false);
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      setSearchingTr(true);
      api
        .searchTranscripts(q, scopeAll ? undefined : activeCourse, ctrl.signal)
        .then((res) => setTrHits(res.hits.slice(0, 6)))
        .catch(() => {})
        .finally(() => setSearchingTr(false));
    }, 180);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, query, scopeAll, activeCourse]);

  const flatItems = useMemo<FlatItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: FlatItem[] = [];

    if (!q && lastPosition && onResumeLast) {
      list.push({
        key: 'resume-last',
        kind: 'resume',
        label: `继续上次：${lastPosition.transcriptTitle || lastPosition.topic}`,
        sub: `${lastPosition.course}${lastPosition.sectionHeading ? ` · ${lastPosition.sectionHeading}` : ''}`,
        run: () => {
          onResumeLast();
          onClose();
        },
      });
    }

    const inScope = <T extends { course: string }>(arr: T[]) =>
      scopeAll ? arr : arr.filter((x) => x.course === activeCourse);

    const matchedLessons = inScope(lessons)
      .filter(
        (m) =>
          !q ||
          m.topic.toLowerCase().includes(q) ||
          m.plain_summary.toLowerCase().includes(q) ||
          m.course.toLowerCase().includes(q)
      )
      .slice(0, 6);

    for (const m of matchedLessons) {
      list.push({
        key: `ls-${m.id}`,
        kind: 'lesson',
        label: m.topic,
        sub: `${m.course} · 微课章节`,
        run: () => {
          onSelectLesson(m.course, m.topic);
          onClose();
        },
      });
    }

    for (const h of trHits) {
      list.push({
        key: `tr-${h.id}`,
        kind: 'transcript',
        label: `${h.title}${h.section_heading ? ` · ${h.section_heading}` : ''}`,
        sub: `${h.course}${h.teacher ? ` · ${h.teacher}` : ''}${h.timestamp ? ` · [${h.timestamp}]` : ''} · ${h.match_count} 处`,
        snippet: h.snippet,
        run: () => {
          onSelectTranscriptHit({
            id: h.id,
            course: h.course,
            sectionId: h.section_id,
            highlight: query.trim(),
          });
          onClose();
        },
      });
    }

    const matchedTerms = inScope(glossary)
      .filter(
        (g) =>
          !q ||
          g.zh.toLowerCase().includes(q) ||
          g.en.toLowerCase().includes(q) ||
          (g.abbr || '').toLowerCase().includes(q)
      )
      .slice(0, 6);

    for (const t of matchedTerms) {
      list.push({
        key: `gl-${t.id}`,
        kind: 'term',
        label: `${t.zh} (${t.en}${t.abbr ? `, ${t.abbr}` : ''})`,
        sub: `${t.course} · ${t.topic}`,
        run: () => {
          onSelectTerm(t);
          onClose();
        },
      });
    }

    if (q) {
      const matchedSlides = inScope(slides)
        .filter((s) => s.caption.toLowerCase().includes(q) || s.ocr_snippet.toLowerCase().includes(q))
        .slice(0, 4);
      for (const s of matchedSlides) {
        list.push({
          key: `sl-${s.id}`,
          kind: 'slide',
          label: s.caption,
          sub: `${s.course} · ${s.source_lecture} P${s.source_page}`,
          run: () => {
            onSelectLesson(s.course, s.topic);
            onClose();
          },
        });
      }
    }

    return list;
  }, [query, scopeAll, activeCourse, lastPosition, lessons, trHits, glossary, slides, onSelectLesson, onSelectTerm, onSelectTranscriptHit, onResumeLast, onClose]);

  useEffect(() => {
    setActiveIdx(0);
  }, [flatItems.length, query, scopeAll]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (flatItems.length ? (i + 1) % flatItems.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (flatItems.length ? (i - 1 + flatItems.length) % flatItems.length : 0));
      } else if (e.key === 'Enter' && flatItems[activeIdx]) {
        e.preventDefault();
        flatItems[activeIdx].run();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, flatItems, activeIdx]);

  if (!open) return null;

  const iconFor = (kind: FlatItem['kind']) => {
    if (kind === 'resume') return <Clock className="w-4 h-4 shrink-0" style={{ color: 'var(--action)' }} />;
    if (kind === 'lesson') return <BookOpen className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />;
    if (kind === 'transcript') return <Mic className="w-4 h-4 shrink-0" style={{ color: 'var(--zone-deep)' }} />;
    if (kind === 'term') return <Languages className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />;
    return <ImageIcon className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-start justify-center pt-14 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="全局搜索"
    >
      <div
        className="w-full max-w-2xl rounded-[12px] border border-[var(--divider)] bg-[var(--elevated)] shadow-[var(--shadow-3)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--divider)]">
          <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜章节、54 讲老师原话、中英术语或课件（↑↓ 选择，Enter 打开）..."
            className="flex-1 bg-transparent text-sm focus:outline-none text-[var(--text)]"
          />
          <button
            type="button"
            onClick={() => setScopeAll((s) => !s)}
            className="px-2.5 py-1 rounded-[6px] border border-[var(--divider)] bg-[var(--bg-soft)] text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--control-border)] cursor-pointer shrink-0"
            title="切换搜索范围"
          >
            {scopeAll ? '范围：全部课程' : `范围：${activeCourse}`}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭搜索"
            className="p-1.5 rounded-[6px] hover:bg-[var(--bg-alt)] text-[var(--text-muted)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[62vh] overflow-y-auto p-2 space-y-1">
          {searchingTr && (
            <div className="px-3 py-1.5 text-[11px] text-[var(--text-muted)]">正在检索课堂精校讲义原文…</div>
          )}

          {flatItems.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)] space-y-2">
              <div>在「{scopeAll ? '全部课程' : activeCourse}」中未找到「{query}」</div>
              {!scopeAll && (
                <button
                  type="button"
                  onClick={() => setScopeAll(true)}
                  className="px-3 py-1.5 rounded-[8px] font-semibold cursor-pointer"
                  style={{ background: 'var(--action-subtle)', color: 'var(--action)' }}
                >
                  切换到「全部课程」重新搜索
                </button>
              )}
            </div>
          ) : (
            flatItems.map((it, idx) => {
              const active = idx === activeIdx;
              return (
                <button
                  key={it.key}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={it.run}
                  className="w-full text-left px-3 py-2.5 rounded-[8px] flex items-start justify-between gap-3 cursor-pointer transition-colors"
                  style={
                    active
                      ? { background: 'var(--action-subtle)', color: 'var(--text)' }
                      : { background: 'transparent', color: 'var(--text)' }
                  }
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div className="mt-0.5">{iconFor(it.kind)}</div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-semibold truncate">{it.label}</div>
                      <div className="text-[11.5px] text-[var(--text-muted)] truncate mt-0.5">{it.sub}</div>
                      {it.kind === 'transcript' && it.snippet && (
                        <div className="text-[11.5px] text-[var(--text-secondary)] line-clamp-1 mt-1">{it.snippet}</div>
                      )}
                    </div>
                  </div>
                  {active && <ArrowRight className="w-3.5 h-3.5 shrink-0 mt-1" style={{ color: 'var(--action)' }} />}
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-[var(--divider)] bg-[var(--bg-soft)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>输入 2 字以上自动跨 54 讲原声原文全文检索</span>
          <span className="font-mono">↑↓ 移动 · Enter 打开 · Esc 关闭</span>
        </div>
      </div>
    </div>
  );
};
