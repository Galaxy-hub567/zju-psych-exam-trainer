import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Calendar,
  Clock,
  FileText,
  FileUp,
  ListTree,
  Mic,
  Search,
  Sparkles,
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
  LectureTranscriptDetail,
  LectureTranscriptMeta,
  TranscriptSearchHit,
} from '../types';

interface TranscriptsViewProps {
  courses: CourseItem[];
  transcripts: LectureTranscriptMeta[];
  glossary: GlossaryTerm[];
  initialCourse: CourseName;
  initialTranscriptId?: string;
  onOpenLesson: (course: CourseName, topic: string) => void;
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
    // Strip inline timestamp tokens like `[00:03:48]` or [00:03:48]
    text = text.replace(/`?\[\d{1,2}:\d{2}(?::\d{2})?\]`?\s*/g, '');
  }

  // Split timestamp tokens first if shown
  const parts = showTimestamps
    ? text.split(/(`?\[\d{1,2}:\d{2}(?::\d{2})?\]`?)/g)
    : [text];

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
              className="inline-flex items-center px-1.5 py-0.2 mr-1.5 rounded-md bg-[var(--bg-alt)] border border-[var(--line)] font-mono text-[11px] text-[var(--text-muted)] align-baseline select-none"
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
                    className="px-1 py-0.5 rounded bg-amber-300/60 dark:bg-amber-500/40 text-[var(--text)] font-semibold"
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

    // Embedded H3 anchor marker from splitter
    if (trimmed.startsWith('@@SUBHEAD@@')) {
      const rest = trimmed.slice('@@SUBHEAD@@'.length);
      const sep = rest.indexOf('@@');
      const sid = rest.slice(0, sep);
      const title = rest.slice(sep + 2);
      nodes.push(
        <h3
          key={`h3-${i}`}
          id={sid}
          className="scroll-mt-24 pt-3 pb-1 text-[15px] font-bold text-[var(--text)] flex items-center gap-2"
        >
          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'var(--zone-deep)' }} />
          <span>{renderTextWithTimestampsAndHighlight(title, showTimestamps, highlight, glossary)}</span>
        </h3>
      );
      i++;
      continue;
    }

    // H4 heading
    const h4 = trimmed.match(/^####\s+(.+)$/);
    if (h4) {
      nodes.push(
        <h4 key={`h4-${i}`} className="pt-2 text-[14px] font-semibold text-[var(--text)]">
          {renderTextWithTimestampsAndHighlight(h4[1], showTimestamps, highlight, glossary)}
        </h4>
      );
      i++;
      continue;
    }

    // Markdown table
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
        <div key={`tbl-${i}`} className="my-3 rounded-2xl border border-[var(--line-mid)] bg-[var(--surface)] overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-[var(--bg-alt)] border-b border-[var(--line-mid)]">
                {headers.map((h, hi) => (
                  <th key={hi} className="px-3 py-2 font-bold text-[var(--text)] whitespace-nowrap">
                    {renderTextWithTimestampsAndHighlight(h, showTimestamps, highlight, glossary)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b last:border-b-0 border-[var(--line)]">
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

    // Blockquote
    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      nodes.push(
        <div
          key={`bq-${i}`}
          className="my-2.5 px-4 py-2.5 rounded-xl border-l-[3px] bg-[var(--bg-soft)] text-[0.94em] text-[var(--text-secondary)] space-y-1"
          style={{ borderColor: 'var(--zone-deep)' }}
        >
          {qLines.map((ql, qi) => (
            <div key={qi}>{renderTextWithTimestampsAndHighlight(ql, showTimestamps, highlight, glossary)}</div>
          ))}
        </div>
      );
      continue;
    }

    // List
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
          className={`my-2 pl-5 space-y-1.5 ${isOl ? 'list-decimal' : 'list-disc'} marker:text-[var(--zone-deep)]`}
        >
          {items.map((it, ii) => (
            <li key={ii} className="leading-[1.82]">
              {renderTextWithTimestampsAndHighlight(it, showTimestamps, highlight, glossary)}
            </li>
          ))}
        </Tag>
      );
      continue;
    }

    // Normal paragraph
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
      <p key={`p-${i}`} className="my-2.5 leading-[1.88] text-[var(--text)]">
        {renderTextWithTimestampsAndHighlight(joined, showTimestamps, highlight, glossary)}
      </p>
    );
  }

  return <>{nodes}</>;
};

export const TranscriptsView: React.FC<TranscriptsViewProps> = ({
  courses,
  transcripts,
  glossary,
  initialCourse,
  initialTranscriptId,
  onOpenLesson,
  onAskGpt,
  onRefresh,
}) => {
  const toast = useToast();
  const [course, setCourse] = useState<CourseName>(initialCourse || courses[0]?.name || '认知心理学');
  const [kindFilter, setKindFilter] = useState<'all' | '理论课' | '实验/汇报课'>('all');
  const [selectedId, setSelectedId] = useState<string>(initialTranscriptId || '');
  const [detail, setDetail] = useState<LectureTranscriptDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Reading UX controls
  const [showTimestamps, setShowTimestamps] = useState(false);
  const [fontScale, setFontScale] = useState<'sm' | 'md' | 'lg'>('md');
  const [inLectureQuery, setInLectureQuery] = useState('');

  // Cross-54-lectures global search
  const [globalQuery, setGlobalQuery] = useState('');
  const [globalScopeAll, setGlobalScopeAll] = useState(true);
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<TranscriptSearchHit[] | null>(null);

  // Batch upload custom .md / .txt transcripts
  const [uploading, setUploading] = useState(false);

  const readerTopRef = useRef<HTMLDivElement>(null);

  // Sync external initialTranscriptId jump (e.g. from LearnView card)
  useEffect(() => {
    if (initialTranscriptId) {
      const found = transcripts.find((t) => t.id === initialTranscriptId);
      if (found) {
        setCourse(found.course);
        setSelectedId(found.id);
      }
    }
  }, [initialTranscriptId, transcripts]);

  const courseTranscripts = useMemo(() => {
    return transcripts.filter(
      (t) => t.course === course && (kindFilter === 'all' || t.kind === kindFilter)
    );
  }, [transcripts, course, kindFilter]);

  // Auto-select first lecture of course if current selection isn't in course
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

  // Lazy-load full Markdown content of active lecture
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    api
      .getTranscript(selectedId)
      .then((d) => {
        if (!cancelled) {
          setDetail(d);
          readerTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      })
      .catch((e) => {
        if (!cancelled) toast(e.message || '加载讲义原文失败', 'warn');
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  // Debounced cross-lecture full-text search
  useEffect(() => {
    const q = globalQuery.trim();
    if (!q) {
      setSearchHits(null);
      setSearching(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setSearching(true);
      api
        .searchTranscripts(q, globalScopeAll ? undefined : course)
        .then((res) => setSearchHits(res.hits))
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 220);
    return () => window.clearTimeout(timer);
  }, [globalQuery, globalScopeAll, course]);

  const parsed = useMemo(() => {
    if (!detail?.content_md) return { introLines: [], sections: [] };
    return splitIntoSections(detail.content_md);
  }, [detail?.content_md]);

  const inLectureMatchCount = useMemo(() => {
    const q = inLectureQuery.trim().toLowerCase();
    if (!q || !detail?.content_md) return 0;
    return detail.content_md.toLowerCase().split(q).length - 1;
  }, [inLectureQuery, detail?.content_md]);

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
        toast(`已成功导入 ${added} 讲原文讲义到《${course}》！`, 'ok');
        onRefresh();
      }
    } catch (e: any) {
      toast(e.message || '导入讲义失败', 'warn');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteCustom = async (id: string) => {
    try {
      await api.deleteTranscript(id);
      toast('已删除自定义讲义', 'info');
      onRefresh();
    } catch (e: any) {
      toast(e.message || '删除失败', 'warn');
    }
  };

  const jumpToHeading = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const countByCourse = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of transcripts) map[t.course] = (map[t.course] || 0) + 1;
    return map;
  }, [transcripts]);

  const totalCharsWan = useMemo(
    () => (transcripts.reduce((s, t) => s + (t.char_count || 0), 0) / 10000).toFixed(1),
    [transcripts]
  );

  const fontSizeClass =
    fontScale === 'lg' ? 'text-[16px]' : fontScale === 'sm' ? 'text-[13.5px]' : 'text-[14.8px]';

  return (
    <div className="space-y-5">
      {/* Editorial Top Header + Cross-54-Lecture Full-Text Search */}
      <div className="studio-hero-wash p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--zone-deep)' }}>
              <Mic className="w-4 h-4" />
              <span>课堂原声精校讲义馆 · 全三门课完整逐字精校原文</span>
            </div>
            <h1 className="text-2xl font-bold text-[var(--text)] mt-1" style={{ fontFamily: 'var(--font-display)' }}>
              {transcripts.length} 讲课堂精校原文（共 {totalCharsWan} 万字）
            </h1>
            <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-2xl leading-relaxed">
              收录老师课堂全部口述例证、实验细节与考试口风提示——支持跨全库毫秒级检索、目录定位、双语词卡点查，以及任意章节一键交由 GPT-5 生成矢量知识框架图。
            </p>
          </div>

          <label className="dh-btn dh-btn-secondary !min-h-[38px] !px-3.5 !text-xs cursor-pointer shrink-0">
            <FileUp className="w-3.5 h-3.5" />
            <span>{uploading ? '导入中…' : '导入新讲义 (.md / .txt)'}</span>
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

        {/* Course Selector + Global Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--line)]">
          <div className="flex flex-wrap items-center gap-1.5">
            {courses.map((c) => {
              const active = c.name === course;
              const cnt = countByCourse[c.name] || 0;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCourse(c.name);
                    setGlobalQuery('');
                  }}
                  className="px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-all cursor-pointer inline-flex items-center gap-1.5"
                  style={
                    active
                      ? { background: 'var(--zone-deep)', borderColor: 'var(--zone-deep)', color: 'var(--dio-white)' }
                      : { background: 'var(--surface)', borderColor: 'var(--line-mid)', color: 'var(--text-secondary)' }
                  }
                >
                  <span>{c.name}</span>
                  <span className="opacity-80 font-mono text-[11px]">{cnt}讲</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 flex-1 min-w-[240px] max-w-md">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder="全库检索老师原话（如：返回抑制、三山实验、考试范围）..."
                className="w-full pl-8 pr-8 py-1.5 rounded-full border border-[var(--line-mid)] bg-[var(--surface)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--zone-deep)]"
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
              className="px-2.5 py-1.5 rounded-full text-[11px] border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text-secondary)] shrink-0 cursor-pointer"
              title="切换检索范围：全部课程 或 仅当前课程"
            >
              {globalScopeAll ? '全三门课' : '仅本课'}
            </button>
          </div>
        </div>
      </div>

      {/* Cross-Lecture Full-Text Search Results Drawer */}
      {globalQuery.trim() && (
        <div className="rounded-[22px] border border-[var(--line-mid)] bg-[var(--surface)] p-5 shadow-[var(--shadow-2)] space-y-3 animate-rise">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-[var(--text)] flex items-center gap-2">
              <Search className="w-3.5 h-3.5" style={{ color: 'var(--zone-deep)' }} />
              <span>
                {searching
                  ? '正在检索全部精校原文…'
                  : `检索「${globalQuery.trim()}」：命中 ${searchHits?.length || 0} 讲原文`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setGlobalQuery('')}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            >
              关闭检索结果
            </button>
          </div>

          {!searching && searchHits && searchHits.length === 0 && (
            <div className="text-xs text-[var(--text-muted)] py-4 text-center">
              未在讲义原文中找到「{globalQuery.trim()}」，试试换一个核心词或英文缩写。
            </div>
          )}

          {!searching && searchHits && searchHits.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
              {searchHits.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => {
                    const kw = globalQuery.trim();
                    setCourse(hit.course);
                    setSelectedId(hit.id);
                    setInLectureQuery(kw);
                    setGlobalQuery('');
                  }}
                  className="text-left p-3.5 rounded-2xl border border-[var(--line)] bg-[var(--bg-soft)] hover:border-[var(--zone-deep)] transition-all cursor-pointer space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[var(--text)] truncate">
                      [{hit.course}] {hit.title}
                    </span>
                    <span
                      className="px-2 py-0.5 rounded-full font-mono text-[10px] shrink-0 font-semibold"
                      style={{ background: 'var(--zone-tint)', color: 'var(--zone-deep)' }}
                    >
                      {hit.match_count} 处
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-[var(--text-muted)]">
                    {hit.teacher && <span>主讲：{hit.teacher}</span>}
                    {hit.section_heading && <span className="truncate max-w-[240px]">小节：{hit.section_heading}</span>}
                    {hit.timestamp && <span className="font-mono">[{hit.timestamp}]</span>}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                    {renderTextWithTimestampsAndHighlight(hit.snippet, true, globalQuery.trim(), [])}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main 3-Column Editorial Reader Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-[270px_minmax(0,1fr)_225px] lg:grid-cols-[260px_minmax(0,1fr)] gap-5 items-start">
        {/* Left Lecture Selector List */}
        <aside className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-3 shadow-[var(--shadow-1)] space-y-2.5 lg:sticky lg:top-20">
          <div className="flex items-center justify-between px-1.5">
            <span className="text-xs font-bold text-[var(--text)]">{course} · 讲次列表</span>
            <div className="inline-flex rounded-full bg-[var(--bg-soft)] p-0.5 border border-[var(--line)] text-[10.5px]">
              {(['all', '理论课', '实验/汇报课'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className="px-2 py-0.5 rounded-full cursor-pointer font-medium"
                  style={
                    kindFilter === k
                      ? { background: 'var(--zone-deep)', color: 'var(--dio-white)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {k === 'all' ? '全部' : k === '理论课' ? '理论' : '实验'}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 max-h-[68vh] overflow-y-auto pr-0.5">
            {courseTranscripts.length === 0 ? (
              <div className="p-5 text-center text-xs text-[var(--text-muted)] space-y-2">
                <FileText className="w-6 h-6 mx-auto opacity-50" />
                <div>该课程暂无讲义原文</div>
                <div className="text-[11px]">点击右上角「导入新讲义」可批量加入 .md / .txt 课堂实录</div>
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
                    }}
                    className="w-full text-left p-3 rounded-2xl border transition-all cursor-pointer space-y-1"
                    style={
                      active
                        ? {
                            background: 'var(--zone-tint)',
                            borderColor: 'var(--zone-deep)',
                          }
                        : {
                            background: 'var(--bg-soft)',
                            borderColor: 'transparent',
                          }
                    }
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className="text-[11px] font-mono font-bold"
                        style={{ color: active ? 'var(--zone-deep)' : 'var(--text-muted)' }}
                      >
                        #{String(t.lecture_no).padStart(2, '0')} · {t.date_label || '自定义'}
                      </span>
                      {t.teacher && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-[var(--surface)] border border-[var(--line)] text-[var(--text-secondary)]">
                          {t.teacher}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-[var(--text)] line-clamp-2 leading-snug">
                      {t.title.replace(/^第\s*\d+\s*讲\s*·\s*/, '')}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10.5px] text-[var(--text-muted)]">
                      <span className="truncate">{t.topic || t.kind}</span>
                      <span className="shrink-0 font-mono">{(t.char_count / 1000).toFixed(1)}k字</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Center Distraction-Free Editorial Reader */}
        <article
          ref={readerTopRef}
          className="rounded-[24px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow-1)] overflow-hidden min-h-[60vh]"
        >
          {loadingDetail && (
            <div className="p-12 text-center text-sm text-[var(--text-muted)] animate-pulse">
              正在加载课堂精校讲义全文…
            </div>
          )}

          {!loadingDetail && !detail && (
            <div className="p-12 text-center text-sm text-[var(--text-muted)] space-y-2">
              <BookOpen className="w-8 h-8 mx-auto opacity-40" />
              <div>请从左侧选择一讲课堂精校讲义开始阅读</div>
            </div>
          )}

          {!loadingDetail && detail && (
            <>
              {/* Sticky Lecture Reading Toolbar */}
              <div className="p-5 sm:p-6 border-b border-[var(--line)] bg-[var(--bg-soft)]/70 space-y-3.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className="px-2.5 py-0.5 rounded-full font-bold"
                        style={{ background: 'var(--zone-tint)', color: 'var(--zone-deep)' }}
                      >
                        {detail.course} · {detail.kind}
                      </span>
                      {detail.teacher && (
                        <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                          <User className="w-3 h-3" /> {detail.teacher}
                        </span>
                      )}
                      {detail.date_label && (
                        <span className="inline-flex items-center gap-1 text-[var(--text-muted)] font-mono">
                          <Calendar className="w-3 h-3" /> {detail.date_label} {detail.period_label}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-[var(--text-muted)] font-mono">
                        <Clock className="w-3 h-3" /> {(detail.char_count / 1000).toFixed(1)}k 字 · 约 {detail.read_minutes} 分钟
                      </span>
                    </div>
                    <h2
                      className="text-xl sm:text-2xl font-bold text-[var(--text)] leading-snug"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {detail.title}
                    </h2>
                    {detail.summary && (
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{detail.summary}</p>
                    )}
                  </div>

                  {detail.is_custom && (
                    <button
                      type="button"
                      onClick={() => handleDeleteCustom(detail.id)}
                      className="p-2 rounded-full border border-[var(--line-mid)] text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                      title="删除此自定义讲义"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Linked Micro-Lessons + Reading Controls + GPT-5 Action */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--line)]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(detail.topics?.length ? detail.topics : detail.topic ? [detail.topic] : []).map((tp) => (
                      <button
                        key={tp}
                        type="button"
                        onClick={() => onOpenLesson(detail.course, tp)}
                        className="px-2.5 py-1 rounded-full text-[11px] font-semibold border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--zone-deep)] hover:text-[var(--zone-deep)] inline-flex items-center gap-1 cursor-pointer"
                        title="跳转到该章节的 3 分钟微课 + 短视频 + 刷题"
                      >
                        <BookOpen className="w-3 h-3" />
                        <span>对应微课：{tp}</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        onAskGpt({
                          displayLabel: `🗺️ GPT-5 提炼《${detail.title}》核心脉络与考点`,
                          preferWide: true,
                          extraContext: `【当前课堂精校讲义节选】${detail.title}（主讲：${detail.teacher}）\n目录：${detail.headings
                            .map((h) => h.text)
                            .join(' / ')}\n\n核心内容摘录：\n${detail.content_md.slice(0, 5200)}`,
                          prompt: `请基于这份《${detail.course}》「${detail.title}」（主讲：${detail.teacher}）的课堂精校讲义原文，帮我提炼：\n1. 用一段 \`\`\`mermaid flowchart TD\`\`\` 画出本讲核心逻辑框架图；\n2. 用 Markdown 表格总结老师本讲重点强调的概念、实验与中英术语；\n3. 用 > ⚠️ 指出老师课堂口风里最可能出考题的 3 个陷阱。`,
                        })
                      }
                      className="px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                      style={{ background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }}
                    >
                      <Sparkles className="w-3 h-3" /> GPT-5 提炼本讲知识图
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {/* In-lecture search */}
                    <div className="relative">
                      <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                      <input
                        type="text"
                        value={inLectureQuery}
                        onChange={(e) => setInLectureQuery(e.target.value)}
                        placeholder="本讲内高亮检索..."
                        className="w-36 pl-7 pr-6 py-1 rounded-full border border-[var(--line-mid)] bg-[var(--surface)] text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--zone-deep)]"
                      />
                      {inLectureQuery && (
                        <button
                          type="button"
                          onClick={() => setInLectureQuery('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    {inLectureQuery.trim() && (
                      <span className="font-mono text-[10.5px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                        {inLectureMatchCount} 处
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowTimestamps((s) => !s)}
                      className="px-2.5 py-1 rounded-full border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text-secondary)] cursor-pointer"
                    >
                      {showTimestamps ? '隐藏时间戳' : '显示时间戳'}
                    </button>

                    <div className="inline-flex rounded-full border border-[var(--line-mid)] bg-[var(--surface)] overflow-hidden">
                      {(['sm', 'md', 'lg'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setFontScale(sz)}
                          className="px-2 py-1 cursor-pointer font-mono text-[10.5px]"
                          style={
                            fontScale === sz
                              ? { background: 'var(--zone-tint)', color: 'var(--zone-deep)', fontWeight: 700 }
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

              {/* Editorial Prose Content */}
              <div className={`px-6 sm:px-9 py-7 max-w-[780px] mx-auto ${fontSizeClass}`}>
                {/* Intro / Metadata Note */}
                {parsed.introLines.length > 0 && (
                  <div className="mb-6 pb-4 border-b border-[var(--line)] text-[13px] text-[var(--text-secondary)]">
                    <SectionBody
                      lines={parsed.introLines.filter((l) => !l.trim().startsWith('# '))}
                      showTimestamps={showTimestamps}
                      highlight={inLectureQuery}
                      glossary={glossary}
                    />
                  </div>
                )}

                {/* Sections with per-section GPT-5 Explain button */}
                <div className="space-y-8">
                  {parsed.sections.map((sec) => (
                    <section key={sec.id} id={sec.id} className="scroll-mt-24 space-y-2">
                      <div className="pb-2 border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-2">
                        <h2
                          className="text-lg font-bold text-[var(--text)] flex items-center gap-2.5"
                          style={{ fontFamily: 'var(--font-display)' }}
                        >
                          <span className="w-1 h-5 rounded-full shrink-0" style={{ background: 'var(--zone-deep)' }} />
                          <span>{sec.heading}</span>
                        </h2>
                        <button
                          type="button"
                          onClick={() =>
                            onAskGpt({
                              displayLabel: `🤖 讲透本节：${sec.heading}`,
                              preferWide: true,
                              extraContext: `【课堂精校原文 · ${detail.course} · ${detail.title}（${detail.teacher}）】\n小节：${sec.heading}\n\n${sec.rawText.slice(0, 4800)}`,
                              prompt: `请结合老师在课堂上讲的这一节原文「${sec.heading}」，帮我：\n1. 用大白话和直观例子讲透核心逻辑；\n2. 若涉及流程或概念对比，用 Mermaid 图或 Markdown 表格可视化；\n3. 提炼出考场可直接默写的中英双语关键词与防混坑。`,
                            })
                          }
                          className="px-2.5 py-1 rounded-full text-[11px] font-semibold border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text-secondary)] hover:border-[var(--dio-mint-deep)] hover:text-[var(--dio-mint-deep)] inline-flex items-center gap-1 cursor-pointer shrink-0"
                          title="把这一节老师原话发给 GPT-5 画图与深度讲解"
                        >
                          <Sparkles className="w-3 h-3" /> GPT-5 讲透本节
                        </button>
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

        {/* Right Floating Table of Contents (Desktop XL+) */}
        <aside className="hidden xl:block rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-4 shadow-[var(--shadow-1)] sticky top-20 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text)] pb-2 border-b border-[var(--line)]">
            <ListTree className="w-3.5 h-3.5" style={{ color: 'var(--zone-deep)' }} />
            <span>本讲大纲目录</span>
          </div>
          <div className="space-y-1 max-h-[66vh] overflow-y-auto pr-1 text-[11.5px]">
            {(detail?.headings || []).length === 0 ? (
              <div className="text-[var(--text-muted)] py-2">暂无分节标题</div>
            ) : (
              (detail?.headings || []).map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => jumpToHeading(h.id)}
                  className={`w-full text-left py-1 px-2 rounded-lg hover:bg-[var(--bg-soft)] transition-colors cursor-pointer line-clamp-2 ${
                    h.level === 2
                      ? 'font-semibold text-[var(--text)]'
                      : 'pl-4 text-[var(--text-muted)] hover:text-[var(--text)] text-[11px]'
                  }`}
                >
                  {h.text}
                </button>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
