import React, { useEffect, useMemo, useState } from 'react';
import { Search, BookOpen, Languages, Image as ImageIcon, X } from 'lucide-react';
import type { GlossaryTerm, MicroLesson, SlideItem } from '../types';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  lessons: MicroLesson[];
  glossary: GlossaryTerm[];
  slides: SlideItem[];
  onSelectLesson: (course: string, topic: string) => void;
  onSelectTerm: (term: GlossaryTerm) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  lessons,
  glossary,
  slides,
  onSelectLesson,
  onSelectTerm,
}) => {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedLessons = lessons
      .filter((m) => !q || m.topic.toLowerCase().includes(q) || m.plain_summary.toLowerCase().includes(q) || m.course.includes(q))
      .slice(0, 6);
    const matchedTerms = glossary
      .filter((g) => !q || g.zh.toLowerCase().includes(q) || g.en.toLowerCase().includes(q) || (g.abbr || '').toLowerCase().includes(q))
      .slice(0, 8);
    const matchedSlides = q
      ? slides.filter((s) => s.caption.toLowerCase().includes(q) || s.ocr_snippet.toLowerCase().includes(q)).slice(0, 5)
      : [];
    return { matchedLessons, matchedTerms, matchedSlides };
  }, [query, lessons, glossary, slides]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center pt-16 p-4" onClick={onClose}>
      <div
        className="w-full max-w-2xl rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--border-soft)]">
          <Search className="w-4 h-4 text-[var(--text-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="瞬搜任意中文/英文术语、微课考点、经典实验或 PPT 图表 (Esc 关闭)..."
            className="flex-1 bg-transparent text-sm focus:outline-none text-[var(--text-ink)]"
          />
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-[var(--bg-subtle)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-3 space-y-4 text-xs">
          {results.matchedLessons.length > 0 && (
            <div>
              <div className="px-2 pb-1 font-semibold text-[var(--text-muted)] flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5" /> 极速微课单元
              </div>
              {results.matchedLessons.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => { onSelectLesson(m.course, m.topic); onClose(); }}
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-[var(--accent-blue-soft)] flex items-center justify-between cursor-pointer"
                >
                  <span className="font-medium text-sm">{m.topic}</span>
                  <span className="text-[var(--text-muted)]">{m.course} · Day {m.day_assigned}</span>
                </button>
              ))}
            </div>
          )}

          {results.matchedTerms.length > 0 && (
            <div>
              <div className="px-2 pb-1 font-semibold text-[var(--text-muted)] flex items-center gap-1">
                <Languages className="w-3.5 h-3.5" /> 双语术语
              </div>
              {results.matchedTerms.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => { onSelectTerm(t); onClose(); }}
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-[var(--accent-blue-soft)] flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div>
                    <span className="font-semibold text-sm">{t.zh}</span>
                    <span className="ml-2 font-mono text-[var(--text-muted)]">{t.en} {t.abbr ? `(${t.abbr})` : ''}</span>
                  </div>
                  <span className="text-[var(--text-muted)] shrink-0">{t.course}</span>
                </button>
              ))}
            </div>
          )}

          {results.matchedSlides.length > 0 && (
            <div>
              <div className="px-2 pb-1 font-semibold text-[var(--text-muted)] flex items-center gap-1">
                <ImageIcon className="w-3.5 h-3.5" /> 高清课件原图
              </div>
              {results.matchedSlides.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => { onSelectLesson(s.course, s.topic); onClose(); }}
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-[var(--accent-blue-soft)] flex items-center justify-between gap-3 cursor-pointer"
                >
                  <span className="truncate">{s.caption}</span>
                  <span className="text-[var(--text-muted)] shrink-0">{s.course}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
