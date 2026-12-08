import React, { useEffect, useState } from 'react';
import katex from 'katex';
import type { GlossaryTerm } from '../types';

interface MathTextProps {
  text: string;
  glossary?: GlossaryTerm[];
  className?: string;
}

function renderBoldAndGlossary(
  segment: string,
  glossary: GlossaryTerm[],
  onSelectTerm: (t: GlossaryTerm) => void,
  keyPrefix: string
): React.ReactNode[] {
  // First split **bold** markers
  const boldParts = segment.split(/(\*\*[^*]+\*\*)/g);
  const termMap = new Map<string, GlossaryTerm>();
  const keywords: string[] = [];
  if (glossary.length > 0) {
    for (const g of glossary) {
      if (g.zh && g.zh.length >= 2 && !termMap.has(g.zh)) {
        termMap.set(g.zh, g);
        keywords.push(g.zh);
      }
    }
    keywords.sort((a, b) => b.length - a.length);
  }
  const topKeywords = keywords.slice(0, 90);
  const kwRegex = topKeywords.length > 0 ? new RegExp(`(${topKeywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g') : null;

  const nodes: React.ReactNode[] = [];
  boldParts.forEach((bp, bi) => {
    const isBold = bp.startsWith('**') && bp.endsWith('**') && bp.length > 4;
    const inner = isBold ? bp.slice(2, -2) : bp;
    if (!kwRegex) {
      nodes.push(isBold ? <strong key={`${keyPrefix}-b-${bi}`} className="font-semibold">{inner}</strong> : <React.Fragment key={`${keyPrefix}-t-${bi}`}>{inner}</React.Fragment>);
      return;
    }
    const subParts = inner.split(kwRegex);
    const renderedSub = subParts.map((sp, si) => {
      const term = termMap.get(sp);
      if (term) {
        return (
          <button
            key={`${keyPrefix}-${bi}-${si}`}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectTerm(term);
            }}
            title={`${term.en}${term.abbr ? ` (${term.abbr})` : ''} — 点击查看双语卡片`}
            className="inline-flex items-baseline gap-0.5 px-1.5 py-0.2 mx-0.5 rounded-md bg-[var(--zone-tint)] text-[var(--zone-deep)] border border-[var(--zone-deep)]/20 hover:border-[var(--zone-deep)] cursor-pointer text-[0.94em] font-medium transition-colors"
          >
            <span>{sp}</span>
          </button>
        );
      }
      return <React.Fragment key={`${keyPrefix}-${bi}-${si}`}>{sp}</React.Fragment>;
    });
    nodes.push(isBold ? <strong key={`${keyPrefix}-b-${bi}`} className="font-semibold">{renderedSub}</strong> : <React.Fragment key={`${keyPrefix}-t-${bi}`}>{renderedSub}</React.Fragment>);
  });
  return nodes;
}

export const MathText: React.FC<MathTextProps> = ({ text, glossary = [], className = '' }) => {
  const [activeTerm, setActiveTerm] = useState<GlossaryTerm | null>(null);

  useEffect(() => {
    if (!activeTerm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveTerm(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTerm]);

  if (!text) return null;

  // Split display $$...$$ and inline $...$ safely
  const tokens = text.split(/(\$\$[^$]+\$\$|\$[^$\n]+\$)/g);

  return (
    <span className={className}>
      {tokens.map((tok, i) => {
        if (tok.startsWith('$$') && tok.endsWith('$$') && tok.length > 4) {
          const expr = tok.slice(2, -2).trim();
          const html = katex.renderToString(expr, { displayMode: true, throwOnError: false });
          return <span key={i} className="block my-2 overflow-x-auto" dangerouslySetInnerHTML={{ __html: html }} />;
        }
        if (tok.startsWith('$') && tok.endsWith('$') && tok.length > 2) {
          const expr = tok.slice(1, -1).trim();
          const html = katex.renderToString(expr, { displayMode: false, throwOnError: false });
          return <span key={i} className="inline-block align-middle mx-0.5" dangerouslySetInnerHTML={{ __html: html }} />;
        }
        return <React.Fragment key={i}>{renderBoldAndGlossary(tok, glossary, setActiveTerm, `seg-${i}`)}</React.Fragment>;
      })}

      {activeTerm && (
        <span
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[2px] p-4"
          onClick={() => setActiveTerm(null)}
        >
          <span
            className="block max-w-md w-full rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow-3)] text-left animate-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="flex items-start justify-between gap-3">
              <span>
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[var(--zone-tint)] text-[var(--zone-deep)]">
                  {activeTerm.course} · {activeTerm.topic}
                </span>
                <span className="block text-lg font-bold mt-2 text-[var(--text)]">{activeTerm.zh}</span>
                <span className="block text-sm font-mono text-[var(--text-muted)]">
                  {activeTerm.en} {activeTerm.abbr ? `(${activeTerm.abbr})` : ''}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setActiveTerm(null)}
                className="px-2.5 py-1 text-xs rounded-full border border-[var(--line-mid)] text-[var(--text-secondary)] hover:bg-[var(--bg-soft)] cursor-pointer"
              >
                Esc 关闭
              </button>
            </span>
            <span className="block mt-3 text-sm text-[var(--text-secondary)] leading-relaxed">
              <MathText text={activeTerm.plain_def} />
            </span>
            {activeTerm.exam_trap && (
              <span className="block mt-2.5 p-3 rounded-xl bg-[var(--dio-amber-tint)] text-xs text-[var(--dio-amber-deep)]">
                <strong>考场防坑：</strong>
                <MathText text={activeTerm.exam_trap} />
              </span>
            )}
            {activeTerm.example && (
              <span className="block mt-2 text-xs text-[var(--text-muted)]">
                <strong>例子：</strong>
                <MathText text={activeTerm.example} />
              </span>
            )}
          </span>
        </span>
      )}
    </span>
  );
};
