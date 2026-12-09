import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Calendar,
  Check,
  Clock,
  Download,
  FileText,
  FileUp,
  Highlighter,
  Image as ImageIcon,
  Layers,
  ListTree,
  Mic,
  Search,
  Sparkles,
  StickyNote,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { api } from '../api';
import { MathText } from '../components/MathText';
import { useToast } from '../components/Toast';
import type {
  CourseItem,
  CourseName,
  GlossaryTerm,
  LastStudyPosition,
  LectureTranscriptDetail,
  LectureTranscriptMeta,
  SlideItem,
  TranscriptNote,
  TranscriptSearchHit,
} from '../types';

interface TranscriptsViewProps {
  courses: CourseItem[];
  transcripts: LectureTranscriptMeta[];
  slides?: SlideItem[];
  glossary: GlossaryTerm[];
  initialCourse: CourseName;
  initialTarget?: { id: string; sectionId?: string; highlight?: string; nonce: number };
  onOpenLesson: (course: CourseName, topic: string) => void;
  onPositionChange?: (pos: Omit<LastStudyPosition, 'updatedAt'>) => void;
  onAskGpt: (payload: { prompt: string; displayLabel: string; extraContext?: string; preferWide?: boolean }) => void;
  onRefresh: () => void;
}

interface ParsedSection {
  id: string;
  heading: string;
  level: number;
  rawText: string;
  lines: string[];
}

function splitIntoSections(md: string): { introLines: string[]; sections: ParsedSection[] } {
  const allLines = md.replace(/\r\n/g, '\n').split('\n');
  const introLines: string[] = [];
  const sections: ParsedSection[] = [];
  let cur: ParsedSection | null = null;
  let secIdx = 0;

  for (const line of allLines) {
    const m = line.trim().match(/^(#{2,3})\s+(.+)$/);
    if (m) {
      const level = m[1].length;
      const text = m[2].trim();
      if (text === '课程元信息') {
        if (cur) cur.lines.push(line);
        else introLines.push(line);
        continue;
      }
      const id = `sec-${secIdx++}`;
      if (level === 2) {
        if (cur) {
          cur.rawText = cur.lines.join('\n');
          sections.push(cur);
        }
        cur = { id, heading: text, level: 2, rawText: '', lines: [] };
      } else {
        if (!cur) {
          cur = { id, heading: text, level: 3, rawText: '', lines: [] };
        } else {
          cur.lines.push(`@@SUBHEAD@@${id}@@${text}`);
        }
      }
      continue;
    }
    if (cur) cur.lines.push(line);
    else introLines.push(line);
  }
  if (cur) {
    cur.rawText = cur.lines.join('\n');
    sections.push(cur);
  }
  return { introLines, sections };
}

function renderTextWithTimestampsAndHighlight(
  raw: string,
  showTimestamps: boolean,
  highlight: string,
  glossary: GlossaryTerm[]
): React.ReactNode {
  let text = raw;
  if (!showTimestamps) {
    text = text.replace(/`?\[\d{1,2}:\d{2}(?::\d{2})?\]`?\s*/g, '');
  }
  const parts = showTimestamps ? text.split(/(`?\[\d{1,2}:\d{2}(?::\d{2})?\]`?)/g) : [text];
  const q = highlight.trim();
  const qEsc = q ? q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
  const qRe = qEsc ? new RegExp(`(${qEsc})`, 'gi') : null;

  return (
    <>
      {parts.map((part, idx) => {
        const tsMatch = part.match(/^`?\[(\d{1,2}:\d{2}(?::\d{2})?)\]`?$/);
        if (tsMatch) {
          return (
            <span
              key={idx}
              className="inline-flex items-center px-1.5 py-0.2 mr-1.5 rounded-[5px] bg-[var(--bg-alt)] border border-[var(--divider)] font-mono tabular-nums text-[11px] text-[var(--text-muted)] align-baseline select-none"
            >
              {tsMatch[1]}
            </span>
          );
        }
        if (qRe && qRe.test(part)) {
          qRe.lastIndex = 0;
          const sub = part.split(qRe);
          return (
            <React.Fragment key={idx}>
              {sub.map((seg, si) =>
                seg.toLowerCase() === q.toLowerCase() ? (
                  <mark
                    key={si}
                    data-search-hit="1"
                    className="px-1 py-0.5 rounded-[4px] font-semibold"
                    style={{ background: 'var(--attention-bg)', color: 'var(--attention)' }}
                  >
                    {seg}
                  </mark>
                ) : (
                  <MathText key={si} text={seg} glossary={glossary} />
                )
              )}
            </React.Fragment>
          );
        }
        return <MathText key={idx} text={part} glossary={glossary} />;
      })}
    </>
  );
}

const SectionBody: React.FC<{
  lines: string[];
  showTimestamps: boolean;
  highlight: string;
  glossary: GlossaryTerm[];
}> = ({ lines, showTimestamps, highlight, glossary }) => {
  const nodes: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || /^---+$/.test(trimmed)) {
      i++;
      continue;
    }

    if (trimmed.startsWith('@@SUBHEAD@@')) {
      const rest = trimmed.slice('@@SUBHEAD@@'.length);
      const sep = rest.indexOf('@@');
      const sid = rest.slice(0, sep);
      const title = rest.slice(sep + 2);
      nodes.push(
        <h3
          key={`h3-${i}`}
          id={sid}
          className="scroll-mt-24 pt-4 pb-1 text-[16px] font-bold text-[var(--text)] flex items-center gap-2"
        >
          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'var(--zone)' }} />
          <span>{renderTextWithTimestampsAndHighlight(title, showTimestamps, highlight, glossary)}</span>
        </h3>
      );
      i++;
      continue;
    }

    const h4 = trimmed.match(/^####\s+(.+)$/);
    if (h4) {
      nodes.push(
        <h4 key={`h4-${i}`} className="pt-2.5 text-[14.5px] font-semibold text-[var(--text)]">
          {renderTextWithTimestampsAndHighlight(h4[1], showTimestamps, highlight, glossary)}
        </h4>
      );
      i++;
      continue;
    }

    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(lines[i + 1].trim())
    ) {
      const splitRow = (ln: string) => ln.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const headers = splitRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(splitRow(lines[i]));
        i++;
      }
      nodes.push(
        <div key={`tbl-${i}`} className="my-3 rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-[var(--bg-soft)] border-b border-[var(--divider)]">
                {headers.map((h, hi) => (
                  <th key={hi} className="px-3 py-2 font-bold text-[var(--text)] whitespace-nowrap">
                    {renderTextWithTimestampsAndHighlight(h, showTimestamps, highlight, glossary)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b last:border-b-0 border-[var(--divider)]">
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-3 py-2 align-top text-[var(--text-secondary)]">
                      {renderTextWithTimestampsAndHighlight(r[ci] || '', showTimestamps, highlight, glossary)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      nodes.push(
        <div
          key={`bq-${i}`}
          className="my-3 px-4 py-2.5 rounded-[8px] border-l-[3px] bg-[var(--bg-soft)] text-[0.94em] text-[var(--text-secondary)] space-y-1"
          style={{ borderColor: 'var(--zone-deep)' }}
        >
          {qLines.map((ql, qi) => (
            <div key={qi}>{renderTextWithTimestampsAndHighlight(ql, showTimestamps, highlight, glossary)}</div>
          ))}
        </div>
      );
      continue;
    }

    const isUl = /^[-*•]\s+/.test(trimmed);
    const isOl = /^\d+[.)、]\s+/.test(trimmed);
    if (isUl || isOl) {
      const items: string[] = [];
      while (i < lines.length) {
        const curT = lines[i].trim();
        const m = isOl ? curT.match(/^\d+[.)、]\s+(.+)$/) : curT.match(/^[-*•]\s+(.+)$/);
        if (m) {
          items.push(m[1]);
          i++;
        } else {
          break;
        }
      }
      const Tag = isOl ? 'ol' : 'ul';
      nodes.push(
        <Tag
          key={`lst-${i}`}
          className={`my-2.5 pl-5 space-y-1.5 ${isOl ? 'list-decimal' : 'list-disc'} marker:text-[var(--text-muted)]`}
        >
          {items.map((it, ii) => (
            <li key={ii} className="leading-[1.78]">
              {renderTextWithTimestampsAndHighlight(it, showTimestamps, highlight, glossary)}
            </li>
          ))}
        </Tag>
      );
      continue;
    }

    const pLines = [trimmed];
    i++;
    while (i < lines.length) {
      const nt = lines[i].trim();
      if (
        !nt ||
        nt.startsWith('@@SUBHEAD@@') ||
        nt.startsWith('####') ||
        nt.startsWith('>') ||
        /^---+$/.test(nt) ||
        /^[-*•]\s+/.test(nt) ||
        /^\d+[.)、]\s+/.test(nt)
      ) {
        break;
      }
      pLines.push(nt);
      i++;
    }
    const joined = pLines.join(' ');
    nodes.push(
      <p key={`p-${i}`} className="my-3 leading-[1.82] text-[var(--text)]">
        {renderTextWithTimestampsAndHighlight(joined, showTimestamps, highlight, glossary)}
      </p>
    );
  }

  return <>{nodes}</>;
};

export const TranscriptsView: React.FC<TranscriptsViewProps> = ({
  courses,
  transcripts,
  slides = [],
  glossary,
  initialCourse,
  initialTarget,
  onOpenLesson,
  onPositionChange,
  onAskGpt,
  onRefresh,
}) => {
  const toast = useToast();
  const [course, setCourse] = useState<CourseName>(initialCourse || courses[0]?.name || '认知心理学');
  const [kindFilter, setKindFilter] = useState<'all' | '理论课' | '实验/汇报课'>('all');
  const [selectedId, setSelectedId] = useState<string>(initialTarget?.id || '');
  const [detail, setDetail] = useState<LectureTranscriptDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Reading Preferences & Right Utility Panel (`toc` | `slides` | `notes`)
  const [showTimestamps, setShowTimestamps] = useState(false);
  const [serifFont, setSerifFont] = useState(false);
  const [fontScale, setFontScale] = useState<'sm' | 'md' | 'lg'>('md');
  const [inLectureQuery, setInLectureQuery] = useState(initialTarget?.highlight || '');
  const [rightTab, setRightTab] = useState<'toc' | 'slides' | 'notes'>('toc');
  const [slidePreview, setSlidePreview] = useState<SlideItem | null>(null);

  // Saved highlights & notes for active lecture
  const [notes, setNotes] = useState<TranscriptNote[]>([]);
  const [selectionQuote, setSelectionQuote] = useState<{ text: string; sectionId: string; sectionHeading: string } | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [cardModal, setCardModal] = useState<{
    noteId?: string;
    front: string;
    back: string;
    en: string;
    trap: string;
    sourceRef: string;
  } | null>(null);
  const [savingCard, setSavingCard] = useState(false);

  // Cross-lecture global search with race-condition cancellation + Back-to-search recovery
  const [globalQuery, setGlobalQuery] = useState('');
  const [globalScopeAll, setGlobalScopeAll] = useState(true);
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<TranscriptSearchHit[] | null>(null);
  const [savedSearchReturn, setSavedSearchReturn] = useState<{ query: string; hits: TranscriptSearchHit[] } | null>(null);
  const [pendingScrollAnchor, setPendingScrollAnchor] = useState<{ sectionId?: string; highlight?: string } | null>(null);
  const [uploading, setUploading] = useState(false);

  const detailCacheRef = useRef<Map<string, LectureTranscriptDetail>>(new Map());
  const readerContainerRef = useRef<HTMLDivElement>(null);

  // Sync external deep-jump target (from LearnView / Ctrl+K / Dashboard)
  useEffect(() => {
    if (initialTarget?.id) {
      const found = transcripts.find((t) => t.id === initialTarget.id);
      if (found) {
        setCourse(found.course);
        setSelectedId(found.id);
      }
      if (initialTarget.highlight !== undefined) setInLectureQuery(initialTarget.highlight);
      if (initialTarget.sectionId || initialTarget.highlight) {
        setPendingScrollAnchor({ sectionId: initialTarget.sectionId, highlight: initialTarget.highlight });
      }
    }
  }, [initialTarget?.nonce, initialTarget?.id, transcripts]);

  const courseTranscripts = useMemo(
    () => transcripts.filter((t) => t.course === course && (kindFilter === 'all' || t.kind === kindFilter)),
    [transcripts, course, kindFilter]
  );

  useEffect(() => {
    if (courseTranscripts.length === 0) {
      setSelectedId('');
      setDetail(null);
      return;
    }
    if (!courseTranscripts.some((t) => t.id === selectedId)) {
      setSelectedId(courseTranscripts[0].id);
    }
  }, [courseTranscripts, selectedId]);

  // Cancellable + cached single-lecture detail fetch
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    const cached = detailCacheRef.current.get(selectedId);
    if (cached) {
      setDetail(cached);
      setLoadingDetail(false);
      return;
    }
    const ctrl = new AbortController();
    setLoadingDetail(true);
    api
      .getTranscript(selectedId, ctrl.signal)
      .then((d) => {
        detailCacheRef.current.set(selectedId, d);
        setDetail(d);
      })
      .catch((e: any) => {
        if (e?.name !== 'AbortError') toast(e.message || '加载讲义原文失败', 'warn');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadingDetail(false);
      });
    return () => ctrl.abort();
  }, [selectedId, toast]);

  // Load saved notes for active lecture
  const loadNotes = (tid: string) => {
    if (!tid) return setNotes([]);
    api
      .getNotes({ transcript_id: tid })
      .then(setNotes)
      .catch(() => setNotes([]));
  };

  useEffect(() => {
    loadNotes(selectedId);
    setSelectionQuote(null);
  }, [selectedId]);

  // Execute exact scroll-to-section or scroll-to-highlight once detail renders
  useEffect(() => {
    if (!detail || !pendingScrollAnchor) return;
    const { sectionId, highlight } = pendingScrollAnchor;
    const timer = window.setTimeout(() => {
      let targetEl: HTMLElement | null = null;
      if (highlight) {
        targetEl = readerContainerRef.current?.querySelector('mark[data-search-hit="1"]') as HTMLElement | null;
      }
      if (!targetEl && sectionId) {
        targetEl = document.getElementById(sectionId);
      }
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const flashHost = targetEl.closest('p, li, section') as HTMLElement | null;
        if (flashHost) {
          flashHost.classList.remove('anchor-flash');
          void flashHost.offsetWidth;
          flashHost.classList.add('anchor-flash');
        }
      } else if (sectionId || highlight) {
        toast('已打开讲义，原段位置需要人工核对', 'info');
      }
      setPendingScrollAnchor(null);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [detail, pendingScrollAnchor, toast]);

  // Race-free cross-lecture full-text search with AbortController
  useEffect(() => {
    const q = globalQuery.trim();
    if (!q) {
      setSearchHits(null);
      setSearching(false);
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      api
        .searchTranscripts(q, globalScopeAll ? undefined : course, ctrl.signal)
        .then((res) => setSearchHits(res.hits))
        .catch(() => {})
        .finally(() => {
          if (!ctrl.signal.aborted) setSearching(false);
        });
    }, 200);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [globalQuery, globalScopeAll, course]);

  const parsed = useMemo(() => {
    if (!detail?.content_md) return { introLines: [], sections: [] };
    return splitIntoSections(detail.content_md);
  }, [detail?.content_md]);

  // Slides mapped to the active lecture's topics for side-by-side "对照课件"
  const matchedSlides = useMemo(() => {
    if (!detail) return [];
    const topicSet = new Set(detail.topics?.length ? detail.topics : detail.topic ? [detail.topic] : []);
    return slides.filter((s) => s.course === detail.course && (topicSet.size === 0 || topicSet.has(s.topic)));
  }, [detail, slides]);

  const inLectureMatchCount = useMemo(() => {
    const q = inLectureQuery.trim().toLowerCase();
    if (!q || !detail?.content_md) return 0;
    return detail.content_md.toLowerCase().split(q).length - 1;
  }, [inLectureQuery, detail?.content_md]);

  const handleTextSelection = () => {
    const sel = window.getSelection();
    const txt = sel?.toString().trim() || '';
    if (txt.length < 4 || !detail) {
      return;
    }
    const anchorNode = sel?.anchorNode;
    const secEl =
      anchorNode instanceof HTMLElement
        ? anchorNode.closest('section[data-sec-id]')
        : anchorNode?.parentElement?.closest('section[data-sec-id]');
    const secId = secEl?.getAttribute('data-sec-id') || '';
    const secHeading = secEl?.getAttribute('data-sec-heading') || detail.title;
    setSelectionQuote({ text: txt.slice(0, 600), sectionId: secId, sectionHeading: secHeading });
  };

  const handleSaveHighlightNote = async () => {
    if (!selectionQuote || !detail) return;
    try {
      const reqId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await api.createNote({
        course: detail.course,
        transcript_id: detail.id,
        block_id: selectionQuote.sectionId,
        section_heading: selectionQuote.sectionHeading,
        quote_text: selectionQuote.text,
        note_text: noteDraft.trim(),
        client_req_id: reqId,
      });
      toast('已保存高亮与课堂笔记到本地', 'ok');
      setSelectionQuote(null);
      setNoteDraft('');
      setRightTab('notes');
      loadNotes(detail.id);
    } catch (e: any) {
      toast(e.message || '保存失败，请重试', 'warn');
    }
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardModal || !detail || !cardModal.front.trim() || !cardModal.back.trim()) return;
    setSavingCard(true);
    try {
      await api.noteToCard({
        course: detail.course,
        topic: detail.topic || '课堂摘录',
        front: cardModal.front.trim(),
        back: cardModal.back.trim(),
        en: cardModal.en.trim(),
        exam_trap: cardModal.trap.trim(),
        source_ref: cardModal.sourceRef,
        note_id: cardModal.noteId,
      });
      toast('已制成复习卡并加入今日「练习」到期队列！', 'ok');
      setCardModal(null);
      setSelectionQuote(null);
      loadNotes(detail.id);
      onRefresh();
    } catch (err: any) {
      toast(err.message || '制卡失败', 'warn');
    } finally {
      setSavingCard(false);
    }
  };

  const exportNotesMarkdown = () => {
    if (!detail || notes.length === 0) return;
    const md = [
      `# ${detail.course} · ${detail.title} 课堂笔记`,
      '',
      ...notes.map(
        (n, idx) =>
          `## ${idx + 1}. ${n.section_heading || '课堂摘录'}\n> ${n.quote_text}\n${n.note_text ? `\n**我的批注**：${n.note_text}\n` : ''}`
      ),
    ].join('\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${detail.title}-课堂笔记.md`;
    a.click();
    toast('已导出本讲笔记为 Markdown', 'ok');
  };

  const handleBatchUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    let added = 0;
    try {
      for (const file of Array.from(files)) {
        const text = await file.text();
        if (!text.trim()) continue;
        const cleanTitle = file.name.replace(/\.(md|markdown|txt)$/i, '').replace(/_精校讲义$/, '');
        await api.createTranscript({
          course,
          title: cleanTitle,
          content_md: text,
          source_file: file.name,
        });
        added++;
      }
      if (added > 0) {
        toast(`已导入 ${added} 讲原文讲义到《${course}》`, 'ok');
        onRefresh();
      }
    } catch (e: any) {
      toast(e.message || '导入讲义失败', 'warn');
    } finally {
      setUploading(false);
    }
  };

  const jumpToHeading = (id: string, headingText?: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (detail && onPositionChange) {
        onPositionChange({
          course: detail.course,
          topic: detail.topic,
          kind: 'transcript',
          transcriptId: detail.id,
          transcriptTitle: detail.title,
          sectionId: id,
          sectionHeading: headingText,
        });
      }
    }
  };

  const countByCourse = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of transcripts) map[t.course] = (map[t.course] || 0) + 1;
    return map;
  }, [transcripts]);

  const fontSizeClass =
    fontScale === 'lg' ? 'text-[19px]' : fontScale === 'sm' ? 'text-[15px]' : 'text-[17px]';

  return (
    <div className="space-y-4">
      {/* Compact Top Search & Course Toolbar */}
      <div className="studio-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {courses.map((c) => {
            const active = c.name === course;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setCourse(c.name);
                  setGlobalQuery('');
                }}
                className="px-3 py-1.5 rounded-[8px] text-xs font-semibold border cursor-pointer inline-flex items-center gap-1.5"
                style={
                  active
                    ? { background: 'var(--action)', borderColor: 'var(--action)', color: 'var(--on-action)' }
                    : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                }
              >
                <span>{c.name}</span>
                <span className="opacity-75 font-mono tabular-nums text-[11px]">{countByCourse[c.name] || 0}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-1 min-w-[240px] max-w-xl">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="全库 54 讲原话检索（点击直接跳到匹配段落）..."
              className="w-full h-9 pl-8 pr-8 rounded-[8px] border border-[var(--line-mid)] bg-[var(--bg-soft)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--action)]"
            />
            {globalQuery && (
              <button
                type="button"
                onClick={() => setGlobalQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setGlobalScopeAll((s) => !s)}
            className="h-9 px-2.5 rounded-[8px] text-[11.5px] border border-[var(--divider)] bg-[var(--surface)] text-[var(--text-secondary)] shrink-0 cursor-pointer"
          >
            {globalScopeAll ? '全三门课' : '仅本课'}
          </button>
          <label className="dh-btn dh-btn-secondary !min-h-[36px] !px-3 !text-xs cursor-pointer shrink-0">
            <FileUp className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{uploading ? '导入中…' : '导入 .md'}</span>
            <input
              type="file"
              multiple
              disabled={uploading}
              accept=".md,.markdown,.txt"
              onChange={(e) => {
                handleBatchUpload(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Return-to-Search Breadcrumb */}
      {savedSearchReturn && !globalQuery.trim() && (
        <div className="px-4 py-2 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] flex items-center justify-between text-xs">
          <button
            type="button"
            onClick={() => {
              setGlobalQuery(savedSearchReturn.query);
              setSearchHits(savedSearchReturn.hits);
              setSavedSearchReturn(null);
            }}
            className="inline-flex items-center gap-1.5 font-semibold cursor-pointer"
            style={{ color: 'var(--action)' }}
          >
            <ArrowLeft className="w-3.5 h-3.5" /> 返回「{savedSearchReturn.query}」检索结果（{savedSearchReturn.hits.length} 讲）
          </button>
          <button
            type="button"
            onClick={() => setSavedSearchReturn(null)}
            className="text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
          >
            清除
          </button>
        </div>
      )}

      {/* Cross-Lecture Search Results Panel */}
      {globalQuery.trim() && (
        <div className="studio-panel p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-[var(--text)]">
              {searching ? '正在跨全部讲义检索…' : `「${globalQuery.trim()}」命中 ${searchHits?.length || 0} 讲（点击精准定位段落）`}
            </span>
            <button
              type="button"
              onClick={() => setGlobalQuery('')}
              className="text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            >
              关闭
            </button>
          </div>
          {!searching && searchHits && searchHits.length === 0 && (
            <div className="py-4 text-center text-xs text-[var(--text-muted)]">
              未找到匹配原话。可切换「全三门课」或换用英文缩写重试。
            </div>
          )}
          {!searching && searchHits && searchHits.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-[320px] overflow-y-auto">
              {searchHits.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => {
                    const kw = globalQuery.trim();
                    setSavedSearchReturn({ query: kw, hits: searchHits });
                    setCourse(hit.course);
                    setSelectedId(hit.id);
                    setInLectureQuery(kw);
                    setPendingScrollAnchor({ sectionId: hit.section_id, highlight: kw });
                    setGlobalQuery('');
                  }}
                  className="text-left p-3 rounded-[8px] border border-[var(--divider)] bg-[var(--bg-soft)] hover:border-[var(--action)] cursor-pointer space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[var(--text)] truncate">
                      [{hit.course}] {hit.title}
                    </span>
                    <span className="font-mono text-[11px] shrink-0" style={{ color: 'var(--action)' }}>
                      {hit.match_count} 处
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">
                    {hit.teacher ? `${hit.teacher} · ` : ''}
                    {hit.section_heading || hit.topic}
                    {hit.timestamp ? ` · [${hit.timestamp}]` : ''}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] line-clamp-2">
                    {renderTextWithTimestampsAndHighlight(hit.snippet, true, globalQuery.trim(), [])}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3-Pane Editorial Reader + Slide Split-Pane / Notes Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-[248px_minmax(0,1fr)_310px] lg:grid-cols-[240px_minmax(0,1fr)] gap-4 items-start">
        {/* Left Lecture Index */}
        <aside className="studio-panel p-2.5 space-y-2 lg:sticky lg:top-[72px]">
          <div className="flex items-center justify-between px-1.5">
            <span className="text-xs font-bold text-[var(--text)]">讲次目录</span>
            <div className="inline-flex rounded-[6px] bg-[var(--bg-soft)] p-0.5 border border-[var(--divider)] text-[10.5px]">
              {(['all', '理论课', '实验/汇报课'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className="px-2 py-0.5 rounded-[4px] cursor-pointer font-medium"
                  style={
                    kindFilter === k
                      ? { background: 'var(--action)', color: 'var(--on-action)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {k === 'all' ? '全部' : k === '理论课' ? '理论' : '实验'}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1 max-h-[70vh] overflow-y-auto pr-0.5">
            {courseTranscripts.length === 0 ? (
              <div className="p-4 text-center text-xs text-[var(--text-muted)]">
                <FileText className="w-5 h-5 mx-auto mb-1 opacity-50" />
                暂无讲义，点右上角导入 .md
              </div>
            ) : (
              courseTranscripts.map((t) => {
                const active = t.id === selectedId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(t.id);
                      setInLectureQuery('');
                      onPositionChange?.({
                        course: t.course,
                        topic: t.topic,
                        kind: 'transcript',
                        transcriptId: t.id,
                        transcriptTitle: t.title,
                      });
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-[8px] border transition-colors cursor-pointer space-y-0.5"
                    style={
                      active
                        ? { background: 'var(--action-subtle)', borderColor: 'var(--action)' }
                        : { background: 'transparent', borderColor: 'transparent' }
                    }
                  >
                    <div className="flex items-center justify-between text-[11px] tabular-nums">
                      <span className="font-mono font-semibold" style={{ color: active ? 'var(--action)' : 'var(--text-muted)' }}>
                        #{String(t.lecture_no).padStart(2, '0')} · {t.date_label || '自建'}
                      </span>
                      {t.teacher && <span className="text-[10.5px] text-[var(--text-muted)]">{t.teacher}</span>}
                    </div>
                    <div className="text-[12.5px] font-semibold text-[var(--text)] line-clamp-2 leading-snug">
                      {t.title.replace(/^第\s*\d+\s*讲\s*·\s*/, '')}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Center Editorial Reader */}
        <article ref={readerContainerRef} className="studio-panel overflow-hidden min-h-[65vh]">
          {loadingDetail && (
            <div className="p-10 text-center text-sm text-[var(--text-muted)]">正在载入精校讲义正文…</div>
          )}

          {!loadingDetail && !detail && (
            <div className="p-10 text-center text-sm text-[var(--text-muted)]">
              <Mic className="w-7 h-7 mx-auto mb-2 opacity-40" />
              从左侧选择一讲课堂原文开始阅读
            </div>
          )}

          {!loadingDetail && detail && (
            <>
              {/* Clean Reader Header */}
              <div className="p-5 border-b border-[var(--divider)] bg-[var(--bg-soft)]/60 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--text-muted)] tabular-nums">
                      <span className="font-semibold" style={{ color: 'var(--zone-deep)' }}>
                        {detail.course} · {detail.kind}
                      </span>
                      {detail.teacher && (
                        <span className="inline-flex items-center gap-1">
                          <User className="w-3 h-3" /> {detail.teacher}
                        </span>
                      )}
                      {detail.date_label && (
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Calendar className="w-3 h-3" /> {detail.date_label} {detail.period_label}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Clock className="w-3 h-3" /> {(detail.char_count / 1000).toFixed(1)}k 字 · {detail.read_minutes} 分钟
                      </span>
                    </div>
                    <h1 className="text-[20px] font-bold text-[var(--text)] leading-snug">{detail.title}</h1>
                  </div>

                  {detail.is_custom && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteTranscript(detail.id).catch(() => {});
                        toast('已删除自定义讲义', 'info');
                        onRefresh();
                      }}
                      className="p-1.5 rounded-[6px] border border-[var(--divider)] text-[var(--text-muted)] hover:text-[var(--error)] cursor-pointer"
                      title="删除自定义讲义"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Linked Chapters + Reader Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--divider)]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(detail.topics?.length ? detail.topics : detail.topic ? [detail.topic] : []).map((tp) => (
                      <button
                        key={tp}
                        type="button"
                        onClick={() => onOpenLesson(detail.course, tp)}
                        className="source-chip"
                      >
                        <BookOpen className="w-3 h-3" />
                        <span>对应微课：{tp}</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setRightTab((t) => (t === 'slides' ? 'toc' : 'slides'))}
                      className="source-chip"
                      style={
                        rightTab === 'slides'
                          ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)' }
                          : undefined
                      }
                    >
                      <ImageIcon className="w-3 h-3" />
                      <span>对照课件 ({matchedSlides.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onAskGpt({
                          displayLabel: `提炼《${detail.title}》核心脉络与考点`,
                          preferWide: true,
                          extraContext: `【来源：${detail.course} · ${detail.title}（${detail.teacher}）】\n目录：${detail.headings
                            .map((h) => h.text)
                            .join(' / ')}\n\n节选：\n${detail.content_md.slice(0, 4800)}`,
                          prompt: `请基于这份《${detail.course}》「${detail.title}」课堂精校原文：\n1. 用一段 \`\`\`mermaid flowchart TD\`\`\` 画出本讲核心逻辑图；\n2. 用 Markdown 表格梳理老师重点强调的概念与中英术语；\n3. 用 > ⚠️ 指出老师课堂里重点提示的 3 个易混点或考场陷阱。`,
                        })
                      }
                      className="px-2.5 py-1 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      style={{ background: 'var(--action)', color: 'var(--on-action)' }}
                    >
                      <Sparkles className="w-3 h-3" /> 问 AI 提炼本讲
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                    <div className="relative">
                      <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                      <input
                        type="text"
                        value={inLectureQuery}
                        onChange={(e) => setInLectureQuery(e.target.value)}
                        placeholder="本讲内高亮..."
                        className="w-32 h-7 pl-7 pr-5 rounded-[6px] border border-[var(--divider)] bg-[var(--surface)] text-[11.5px] text-[var(--text)]"
                      />
                      {inLectureQuery && (
                        <button
                          type="button"
                          onClick={() => setInLectureQuery('')}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    {inLectureQuery.trim() && (
                      <span className="font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded bg-[var(--attention-bg)] text-[var(--attention)]">
                        {inLectureMatchCount} 处
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowTimestamps((s) => !s)}
                      className="h-7 px-2 rounded-[6px] border border-[var(--divider)] bg-[var(--surface)] text-[var(--text-secondary)] cursor-pointer"
                    >
                      {showTimestamps ? '隐时间戳' : '时间戳'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSerifFont((s) => !s)}
                      className="h-7 px-2 rounded-[6px] border border-[var(--divider)] bg-[var(--surface)] text-[var(--text-secondary)] cursor-pointer"
                      title="切换宋体 / 无衬线阅读字体"
                    >
                      {serifFont ? '无衬线' : '宋体'}
                    </button>
                    <div className="inline-flex rounded-[6px] border border-[var(--divider)] bg-[var(--surface)] overflow-hidden">
                      {(['sm', 'md', 'lg'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setFontScale(sz)}
                          className="px-1.5 h-7 cursor-pointer font-mono text-[10.5px]"
                          style={
                            fontScale === sz
                              ? { background: 'var(--action-subtle)', color: 'var(--action)', fontWeight: 700 }
                              : { color: 'var(--text-muted)' }
                          }
                        >
                          {sz === 'sm' ? 'A-' : sz === 'md' ? 'A' : 'A+'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Sticky Selection Action Bar (Highlight / Note / Excerpt-to-Card / Ask AI) */}
              {selectionQuote && (
                <div className="sticky top-[56px] z-20 px-5 py-3 border-b border-[var(--action)] bg-[var(--elevated)] shadow-[var(--shadow-2)] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--action)] mr-1.5">已选原文：</span>“{selectionQuote.text}”
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectionQuote(null)}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="可选：写一句你的理解或考场提示..."
                      className="flex-1 min-w-[180px] h-8 px-2.5 rounded-[6px] border border-[var(--line-mid)] bg-[var(--bg-soft)] text-xs text-[var(--text)]"
                    />
                    <button
                      type="button"
                      onClick={handleSaveHighlightNote}
                      className="h-8 px-2.5 rounded-[6px] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      style={{ background: 'var(--attention-bg)', color: 'var(--attention)' }}
                    >
                      <Highlighter className="w-3.5 h-3.5" /> 高亮 / 记笔记
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCardModal({
                          front: selectionQuote.sectionHeading || '课堂核心概念',
                          back: selectionQuote.text,
                          en: '',
                          trap: noteDraft.trim(),
                          sourceRef: `${detail.title} · ${selectionQuote.sectionHeading}`,
                        })
                      }
                      className="h-8 px-2.5 rounded-[6px] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      style={{ background: 'var(--success-bg)', color: 'var(--success)' }}
                    >
                      <Layers className="w-3.5 h-3.5" /> 摘录制卡
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onAskGpt({
                          displayLabel: `基于原文发问：${selectionQuote.sectionHeading}`,
                          preferWide: true,
                          extraContext: `【精准选区出处：${detail.course} · ${detail.title}（${detail.teacher}）· ${selectionQuote.sectionHeading}】\n${selectionQuote.text}`,
                          prompt: `请针对我刚才在老师课堂原文里划出的这一段，用大白话+例子讲透核心机制，并列出考场采分关键词：\n\n「${selectionQuote.text}」`,
                        });
                        setSelectionQuote(null);
                      }}
                      className="h-8 px-2.5 rounded-[6px] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      style={{ background: 'var(--action)', color: 'var(--on-action)' }}
                    >
                      <Sparkles className="w-3.5 h-3.5" /> 带出处问 AI
                    </button>
                  </div>
                </div>
              )}

              {/* Optimal Measure Editorial Prose (max-w-[700px] ≈ 38–42 CJK chars/line) */}
              <div
                onMouseUp={handleTextSelection}
                className={`px-6 sm:px-10 py-7 max-w-[720px] mx-auto ${fontSizeClass} ${serifFont ? 'reader-serif' : ''}`}
              >
                <div className="mb-4 px-3 py-2 rounded-[8px] bg-[var(--bg-soft)] border border-[var(--divider)] text-xs text-[var(--text-muted)]">
                  提示：用鼠标选中任意段落即可弹出「高亮 / 记笔记 / 摘录制卡 / 带出处问 AI」工具条；点击任意小节标题右侧也可直接交由 AI 讲透。
                </div>

                {parsed.introLines.length > 0 && (
                  <div className="mb-6 pb-4 border-b border-[var(--divider)] text-[13.5px] text-[var(--text-secondary)]">
                    <SectionBody
                      lines={parsed.introLines.filter((l) => !l.trim().startsWith('# '))}
                      showTimestamps={showTimestamps}
                      highlight={inLectureQuery}
                      glossary={glossary}
                    />
                  </div>
                )}

                <div className="space-y-9">
                  {parsed.sections.map((sec) => (
                    <section
                      key={sec.id}
                      id={sec.id}
                      data-sec-id={sec.id}
                      data-sec-heading={sec.heading}
                      className="scroll-mt-24 space-y-2"
                    >
                      <div className="pb-2 border-b border-[var(--divider)] flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-[18px] font-bold text-[var(--text)] flex items-center gap-2">
                          <span className="w-1 h-4 rounded-full shrink-0" style={{ background: 'var(--zone-deep)' }} />
                          <span>{sec.heading}</span>
                        </h2>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectionQuote({
                                text: sec.rawText.replace(/@@SUBHEAD@@[^@]+@@/g, '').trim().slice(0, 400),
                                sectionId: sec.id,
                                sectionHeading: sec.heading,
                              })
                            }
                            className="source-chip"
                            title="键盘等效入口：对当前小节记笔记或摘录制卡"
                          >
                            <StickyNote className="w-3 h-3" /> 摘录本节
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onAskGpt({
                                displayLabel: `讲透本节：${sec.heading}`,
                                preferWide: true,
                                extraContext: `【课堂精校原文 · ${detail.course} · ${detail.title}（${detail.teacher}）· ${sec.heading}】\n${sec.rawText.slice(0, 4800)}`,
                                prompt: `请结合老师在课堂上讲的这一节原文「${sec.heading}」：\n1. 先讲透核心机制与生活例子；\n2. 如涉及流程或对比，画 Mermaid 矢量图或 Markdown 表格；\n3. 给出考场可背诵的中英关键词与易混防坑。`,
                              })
                            }
                            className="source-chip"
                          >
                            <Sparkles className="w-3 h-3" /> 问 AI
                          </button>
                        </div>
                      </div>

                      <SectionBody
                        lines={sec.lines}
                        showTimestamps={showTimestamps}
                        highlight={inLectureQuery}
                        glossary={glossary}
                      />
                    </section>
                  ))}
                </div>
              </div>
            </>
          )}
        </article>

        {/* Right Companion Pane: TOC / Side-by-Side PPT Slides / Saved Notes */}
        <aside className="studio-panel p-3.5 xl:sticky xl:top-[72px] space-y-3">
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-[8px] bg-[var(--bg-soft)] border border-[var(--divider)] text-[11.5px]">
            {[
              { key: 'toc' as const, label: '大纲', icon: <ListTree className="w-3 h-3" /> },
              { key: 'slides' as const, label: `课件 ${matchedSlides.length}`, icon: <ImageIcon className="w-3 h-3" /> },
              { key: 'notes' as const, label: `笔记 ${notes.length}`, icon: <StickyNote className="w-3 h-3" /> },
            ].map((tb) => {
              const active = rightTab === tb.key;
              return (
                <button
                  key={tb.key}
                  type="button"
                  onClick={() => setRightTab(tb.key)}
                  className="py-1.5 rounded-[6px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                  style={
                    active
                      ? { background: 'var(--surface)', color: 'var(--action)', boxShadow: 'var(--shadow-1)' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  {tb.icon}
                  <span>{tb.label}</span>
                </button>
              );
            })}
          </div>

          {rightTab === 'toc' && (
            <div className="space-y-1 max-h-[68vh] overflow-y-auto pr-0.5 text-xs">
              {(detail?.headings || []).length === 0 ? (
                <div className="text-[var(--text-muted)] py-4 text-center">暂无分节目录</div>
              ) : (
                (detail?.headings || []).map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => jumpToHeading(h.id, h.text)}
                    className={`w-full text-left py-1.5 px-2 rounded-[6px] hover:bg-[var(--bg-soft)] cursor-pointer line-clamp-2 ${
                      h.level === 2 ? 'font-semibold text-[var(--text)]' : 'pl-4 text-[var(--text-muted)] text-[11.5px]'
                    }`}
                  >
                    {h.text}
                  </button>
                ))
              )}
            </div>
          )}

          {rightTab === 'slides' && (
            <div className="space-y-2.5 max-h-[68vh] overflow-y-auto pr-0.5">
              {matchedSlides.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                  本讲暂无已关联的高清课件图
                </div>
              ) : (
                matchedSlides.map((sl) => (
                  <button
                    key={sl.id}
                    type="button"
                    onClick={() => setSlidePreview(sl)}
                    className="w-full text-left rounded-[8px] border border-[var(--divider)] bg-[var(--bg-soft)] overflow-hidden hover:border-[var(--action)] cursor-pointer"
                  >
                    <div className="aspect-video bg-[var(--bg-alt)] overflow-hidden">
                      <img src={sl.url} alt={sl.caption} className="w-full h-full object-cover" loading="lazy" />
                    </div>
                    <div className="p-2.5 space-y-0.5">
                      <div className="text-xs font-semibold text-[var(--text)] line-clamp-1">{sl.caption}</div>
                      <div className="text-[11px] text-[var(--text-muted)] font-mono">
                        {sl.source_lecture} · P{sl.source_page}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}

          {rightTab === 'notes' && (
            <div className="space-y-2.5 max-h-[68vh] overflow-y-auto pr-0.5">
              {notes.length > 0 && (
                <button
                  type="button"
                  onClick={exportNotesMarkdown}
                  className="w-full dh-btn dh-btn-secondary !min-h-[32px] !text-xs"
                >
                  <Download className="w-3.5 h-3.5" /> 导出本讲笔记 (.md)
                </button>
              )}
              {notes.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-muted)] space-y-1">
                  <div>本讲尚无高亮或笔记</div>
                  <div className="text-[11px]">在左侧正文中选中任意句子即可高亮、记笔记或制卡</div>
                </div>
              ) : (
                notes.map((n) => (
                  <div
                    key={n.id}
                    className="p-3 rounded-[8px] border border-[var(--divider)] bg-[var(--bg-soft)] space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-muted)]">
                      <button
                        type="button"
                        onClick={() => n.block_id && jumpToHeading(n.block_id, n.section_heading)}
                        className="truncate font-semibold hover:underline cursor-pointer"
                        style={{ color: 'var(--action)' }}
                      >
                        {n.section_heading || '回到原文位置'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteNote(n.id).catch(() => {});
                          loadNotes(selectedId);
                        }}
                        className="text-[var(--text-muted)] hover:text-[var(--error)] cursor-pointer"
                        title="删除笔记"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="border-l-2 pl-2 text-[var(--text)] line-clamp-3 leading-relaxed" style={{ borderColor: 'var(--attention)' }}>
                      {n.quote_text}
                    </div>
                    {n.note_text && <div className="text-[var(--text-secondary)]">{n.note_text}</div>}
                    <div className="pt-1 flex items-center justify-between">
                      {n.card_id ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--success)' }}>
                          <Check className="w-3 h-3" /> 已加入复习卡
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setCardModal({
                              noteId: n.id,
                              front: n.section_heading || '课堂摘录概念',
                              back: n.note_text ? `${n.note_text}\n\n原文：${n.quote_text}` : n.quote_text,
                              en: '',
                              trap: '',
                              sourceRef: `${detail?.title || ''} · ${n.section_heading}`,
                            })
                          }
                          className="text-[11px] font-semibold cursor-pointer"
                          style={{ color: 'var(--action)' }}
                        >
                          + 转为复习卡
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Excerpt-to-Flashcard Modal (100% Offline Capable) */}
      {cardModal && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          onClick={() => setCardModal(null)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveCard}
            onClick={(e) => e.stopPropagation()}
            className="max-w-lg w-full rounded-[12px] border border-[var(--divider)] bg-[var(--elevated)] p-5 shadow-[var(--shadow-3)] space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-[var(--text)]">摘录制卡（直接进入「练习」到期队列）</div>
              <button type="button" onClick={() => setCardModal(null)} className="p-1 text-[var(--text-muted)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">出处：{cardModal.sourceRef}</div>
            <label className="block space-y-1">
              <span className="font-semibold text-[var(--text-secondary)]">卡片正面（概念 / 问题）*</span>
              <input
                required
                value={cardModal.front}
                onChange={(e) => setCardModal({ ...cardModal, front: e.target.value })}
                className="w-full h-9 px-3 rounded-[8px] border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-[var(--text-secondary)]">英文术语 / 缩写（可选）</span>
              <input
                value={cardModal.en}
                onChange={(e) => setCardModal({ ...cardModal, en: e.target.value })}
                placeholder="例如：Working Memory (WM)"
                className="w-full h-9 px-3 rounded-[8px] border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)] font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-[var(--text-secondary)]">卡片背面（大白话解释 / 采分要点）*</span>
              <textarea
                required
                rows={4}
                value={cardModal.back}
                onChange={(e) => setCardModal({ ...cardModal, back: e.target.value })}
                className="w-full p-2.5 rounded-[8px] border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)] leading-relaxed"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-[var(--text-secondary)]">易混防坑（可选）</span>
              <input
                value={cardModal.trap}
                onChange={(e) => setCardModal({ ...cardModal, trap: e.target.value })}
                className="w-full h-9 px-3 rounded-[8px] border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCardModal(null)}
                className="dh-btn dh-btn-secondary !min-h-[34px] !text-xs"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={savingCard}
                className="dh-btn dh-btn-accent !min-h-[34px] !text-xs"
              >
                {savingCard ? '保存中…' : '保存并加入到期复习'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Slide Lightbox Modal */}
      {slidePreview && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setSlidePreview(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="max-w-4xl w-full rounded-[12px] border border-[var(--divider)] bg-[var(--elevated)] overflow-hidden shadow-[var(--shadow-3)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--divider)] flex items-center justify-between text-xs">
              <div>
                <div className="font-bold text-[var(--text)]">{slidePreview.caption}</div>
                <div className="text-[var(--text-muted)] font-mono">
                  {slidePreview.source_lecture} · P{slidePreview.source_page}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSlidePreview(null)}
                className="p-1.5 rounded-[6px] hover:bg-[var(--bg-alt)] text-[var(--text-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[76vh]">
              <img src={slidePreview.url} alt={slidePreview.caption} className="max-h-[76vh] w-auto object-contain" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
