import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns2,
  Compass,
  Eye,
  EyeOff,
  FileText,
  GitBranch,
  HelpCircle,
  Layers,
  ListChecks,
  Maximize2,
  Network,
  PlusCircle,
  RotateCcw,
  Search,
  Shuffle,
  Sigma,
  Sparkles,
  Table2,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../api';
import { MathText } from '../components/MathText';
import { RichAiMessage } from '../components/RichAiMessage';
import { useToast } from '../components/Toast';
import type {
  CourseName,
  GlossaryTerm,
  SeniorDefCard,
  SeniorDocMeta,
  SeniorFillDrill,
  SeniorFormulaCard,
  SeniorGuide,
  SeniorGuideItem,
  SeniorMindmap,
  SeniorMindmapNode,
  SeniorVaultData,
} from '../types';

interface SeniorVaultViewProps {
  data: SeniorVaultData | null;
  initialCourse: CourseName;
  glossary: GlossaryTerm[];
  onCourseChange?: (course: CourseName) => void;
  onAskGpt?: (payload: {
    prompt: string;
    displayLabel: string;
    extraContext?: string;
    preferWide?: boolean;
  }) => void;
  onRefresh?: () => void;
}

const CORE_COURSES: CourseName[] = ['认知心理学', '发展心理学', '心理测量'];

const FILL_STORAGE_KEY = 'psystudio.senior_fills_v1';
const DEF_STORAGE_KEY = 'psystudio.senior_defs_v1';

type FillStatus = 'mastered' | 'wrong';
type CogMode = 'mindmaps' | 'guide';
type DevMode = 'fills' | 'defs' | 'timeline' | 'guide';
type PsyMode = 'formulas' | 'matrix' | 'guides';

function courseDotColor(course: string): string {
  if (course === '认知心理学') return 'var(--dio-mint)';
  if (course === '发展心理学') return 'var(--dio-coral)';
  if (course === '心理测量') return 'var(--dio-sky)';
  return 'var(--action)';
}

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function normalizeAnswer(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[，、。；：""''（）()【】\[\]\-—_\s/·]/g, '');
}

function checkFillMatch(userInput: string, drill: SeniorFillDrill): boolean {
  const norm = normalizeAnswer(userInput);
  if (!norm) return false;
  const candidates = [drill.answer, ...(drill.aliases || [])];
  for (const c of candidates) {
    const cn = normalizeAnswer(c);
    if (!cn) continue;
    if (norm === cn) return true;
    // Allow minor prefix/suffix tolerance for longer answers (>= 4 chars)
    if (cn.length >= 4 && (norm.includes(cn) || (norm.length >= 4 && cn.includes(norm)))) {
      return true;
    }
  }
  // Multi-blank answers separated by "；" or "/" or "、"
  const parts = drill.answer
    .split(/[；;/]/)
    .map((p) => normalizeAnswer(p))
    .filter((p) => p.length >= 2);
  if (parts.length >= 2 && parts.every((p) => norm.includes(p))) {
    return true;
  }
  return false;
}

function serializeMindmapBranch(node: SeniorMindmapNode, depth = 0, maxNodes = 60): string {
  const lines: string[] = [];
  const walk = (n: SeniorMindmapNode, d: number) => {
    if (lines.length >= maxNodes) return;
    lines.push(`${'  '.repeat(d)}- ${n.label}`);
    for (const c of n.children || []) {
      walk(c, d + 1);
    }
  };
  walk(node, depth);
  return lines.join('\n');
}

function cleanMermaidLabel(text: string, maxLen = 30): string {
  const s = text
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/["`<>[\]{}|#;]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length <= maxLen) return s || '节点';
  return `${s.slice(0, maxLen - 1)}…`;
}

function buildMindmapMermaid(
  mm: SeniorMindmap,
  branchIdx: number | 'overview'
): { code: string; renderedNodes: number; truncated: boolean } {
  const lines: string[] = ['flowchart LR'];
  let counter = 0;
  let truncated = false;
  const MAX_NODES = 48;

  const nextId = () => `N${counter++}`;

  const root = mm.tree;
  if (branchIdx === 'overview') {
    const rootId = nextId();
    lines.push(`  ${rootId}["${cleanMermaidLabel(mm.title, 26)}"]`);
    lines.push(`  style ${rootId} fill:#344EB1,color:#FFFFFF,stroke:#293F96,stroke-width:2px`);
    for (const l1 of root.children || []) {
      if (counter >= MAX_NODES) {
        truncated = true;
        break;
      }
      const l1Id = nextId();
      lines.push(`  ${rootId} --> ${l1Id}["${cleanMermaidLabel(l1.label, 24)}"]`);
      lines.push(`  style ${l1Id} fill:#E9EEFF,color:#19252D,stroke:#344EB1`);
      const kids = l1.children || [];
      for (const l2 of kids.slice(0, 6)) {
        if (counter >= MAX_NODES) {
          truncated = true;
          break;
        }
        const l2Id = nextId();
        lines.push(`  ${l1Id} --> ${l2Id}("${cleanMermaidLabel(l2.label, 26)}")`);
      }
      if (kids.length > 6 && counter < MAX_NODES) {
        const moreId = nextId();
        lines.push(`  ${l1Id} -.-> ${moreId}("其余 ${kids.length - 6} 项…")`);
      }
    }
  } else {
    const branch = (root.children || [])[branchIdx];
    if (!branch) {
      return { code: `flowchart LR\n  N0["${cleanMermaidLabel(mm.title)}"]`, renderedNodes: 1, truncated: false };
    }
    const bId = nextId();
    lines.push(`  ${bId}["${cleanMermaidLabel(branch.label, 28)}"]`);
    lines.push(`  style ${bId} fill:#344EB1,color:#FFFFFF,stroke:#293F96,stroke-width:2px`);
    const walk = (parentId: string, node: SeniorMindmapNode, depth: number) => {
      for (const ch of node.children || []) {
        if (counter >= MAX_NODES) {
          truncated = true;
          return;
        }
        const cid = nextId();
        const shape =
          depth === 1
            ? `${cid}["${cleanMermaidLabel(ch.label, 28)}"]`
            : `${cid}("${cleanMermaidLabel(ch.label, 30)}")`;
        lines.push(`  ${parentId} --> ${shape}`);
        if (depth === 1) {
          lines.push(`  style ${cid} fill:#E6F4EF,color:#19252D,stroke:#2D9A82`);
        }
        walk(cid, ch, depth + 1);
      }
    };
    walk(bId, branch, 1);
  }

  return { code: lines.join('\n'), renderedNodes: counter, truncated };
}

function buildDevTimelineMermaid(stages: SeniorVaultData['dev_timeline']): string {
  const lines = ['flowchart LR'];
  stages.forEach((st, i) => {
    const id = `S${i}`;
    const p = cleanMermaidLabel(st.piaget.split(/[（(]/)[0], 16);
    const e = cleanMermaidLabel(st.erikson.split(/[（(]/)[0], 16);
    lines.push(`  ${id}["${cleanMermaidLabel(st.stage, 10)} ${cleanMermaidLabel(st.age, 10)} · 皮亚杰:${p} · 埃里克森:${e}"]`);
    if (i > 0) {
      lines.push(`  S${i - 1} --> ${id}`);
    }
  });
  return lines.join('\n');
}

function splitClozePoint(text: string): { lead: string; masked: string } | null {
  // Match colon or dash split for recall masking
  const colonIdx = text.search(/[：:]/);
  if (colonIdx >= 2 && colonIdx <= 28 && text.length - colonIdx > 5) {
    return {
      lead: text.slice(0, colonIdx + 1),
      masked: text.slice(colonIdx + 1).trim(),
    };
  }
  const dashIdx = text.indexOf('——');
  if (dashIdx >= 2 && dashIdx <= 28 && text.length - dashIdx > 5) {
    return {
      lead: text.slice(0, dashIdx + 2),
      masked: text.slice(dashIdx + 2).trim(),
    };
  }
  if (text.length > 26) {
    return {
      lead: text.slice(0, 12),
      masked: text.slice(12),
    };
  }
  return null;
}

function nodeMatchesQuery(node: SeniorMindmapNode, q: string): boolean {
  if (!q) return true;
  if (node.label.toLowerCase().includes(q)) return true;
  return (node.children || []).some((c) => nodeMatchesQuery(c, q));
}

function collectDefaultOpenIds(root: SeniorMindmapNode, maxDepth = 2): Set<string> {
  const set = new Set<string>();
  const walk = (n: SeniorMindmapNode, d: number) => {
    if (d < maxDepth && (n.children || []).length > 0) {
      set.add(n.id);
      for (const c of n.children) walk(c, d + 1);
    }
  };
  walk(root, 0);
  return set;
}

function collectAllOpenIds(root: SeniorMindmapNode): Set<string> {
  const set = new Set<string>();
  const walk = (n: SeniorMindmapNode) => {
    if ((n.children || []).length > 0) {
      set.add(n.id);
      for (const c of n.children) walk(c);
    }
  };
  walk(root);
  return set;
}

/* ==================== On-Demand HD Original Senior PDF Viewer ==================== */
interface SeniorPdfPaneProps {
  docId: string;
  page: number;
  onPageChange: (p: number) => void;
  chapterPageStart?: number;
  chapterTitle?: string;
  compact?: boolean;
}

const SeniorPdfPane: React.FC<SeniorPdfPaneProps> = ({
  docId,
  page,
  onPageChange,
  chapterPageStart,
  chapterTitle,
  compact = false,
}) => {
  const [meta, setMeta] = useState<SeniorDocMeta | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let alive = true;
    setLoadingMeta(true);
    api
      .getSeniorDocMeta(docId)
      .then((m) => {
        if (alive) {
          setMeta(m);
          setLoadingMeta(false);
        }
      })
      .catch(() => {
        if (alive) {
          setMeta({ available: false, doc_id: docId, filename: '', page_count: 0 });
          setLoadingMeta(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [docId]);

  const totalPages = meta?.page_count || 0;
  const safePage = totalPages > 0 ? Math.min(Math.max(1, page), totalPages) : 1;

  useEffect(() => {
    setImgLoaded(false);
    setImgError(false);
  }, [docId, safePage]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
      else if (e.key === 'ArrowLeft' && safePage > 1) onPageChange(safePage - 1);
      else if (e.key === 'ArrowRight' && safePage < totalPages) onPageChange(safePage + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen, safePage, totalPages, onPageChange]);

  if (loadingMeta) {
    return (
      <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-8 text-center text-xs text-[var(--text-muted)]">
        正在载入学长原版 PDF 索引…
      </div>
    );
  }

  if (!meta?.available || totalPages <= 0) {
    return (
      <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-8 text-center space-y-2">
        <FileText className="w-7 h-7 mx-auto text-[var(--text-muted)]" />
        <div className="text-sm font-semibold text-[var(--text)]">当前环境未找到此份原版 PDF 文件</div>
        <div className="text-xs text-[var(--text-muted)]">
          桌面离线版默认内置全部学长原件 PDF；云端精简版保留结构化卡片笔记，可随时切回左侧精编笔记阅读。
        </div>
      </div>
    );
  }

  const pageUrl = api.getSeniorDocPageUrl(docId, safePage, 'hd');
  const thumbStart = Math.max(1, Math.min(safePage - 3, Math.max(1, totalPages - 6)));
  const thumbEnd = Math.min(totalPages, thumbStart + 6);
  const thumbPages: number[] = [];
  for (let i = thumbStart; i <= thumbEnd; i++) thumbPages.push(i);

  return (
    <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] overflow-hidden flex flex-col">
      {/* Toolbar */}
      <div className="px-3.5 py-2.5 bg-[var(--bg-soft)] border-b border-[var(--divider)] flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-bold text-[var(--text)] truncate" title={meta.filename}>
            📄 {meta.filename}
          </div>
          {chapterPageStart && (
            <div className="text-[11px] text-[var(--text-muted)]">
              当前章节对应原件第 {chapterPageStart} 页起
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {chapterPageStart && safePage !== chapterPageStart && (
            <button
              type="button"
              onClick={() => onPageChange(chapterPageStart)}
              className="h-7 px-2 rounded-[6px] border border-[var(--action)] bg-[var(--action-subtle)] text-[11px] font-semibold text-[var(--action)] cursor-pointer"
              title={chapterTitle ? `跳回《${chapterTitle}》所在原件页` : '跳回当前章节起始页'}
            >
              回本章 P.{chapterPageStart}
            </button>
          )}
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label="上一页"
            className="h-7 w-7 rounded-[6px] border border-[var(--divider)] bg-[var(--surface)] text-[var(--text)] disabled:opacity-35 inline-flex items-center justify-center cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <select
            aria-label="跳转 PDF 页码"
            value={safePage}
            onChange={(e) => onPageChange(Number(e.target.value))}
            className="h-7 px-2 rounded-[6px] border border-[var(--divider)] bg-[var(--surface)] text-xs font-mono text-[var(--text)] cursor-pointer"
          >
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
              <option key={p} value={p}>
                P.{p} / {totalPages}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label="下一页"
            className="h-7 w-7 rounded-[6px] border border-[var(--divider)] bg-[var(--surface)] text-[var(--text)] disabled:opacity-35 inline-flex items-center justify-center cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setLightboxOpen(true);
            }}
            title="全屏高清放大查看"
            className="h-7 px-2 rounded-[6px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] hover:border-[var(--action)] hover:text-[var(--action)] inline-flex items-center gap-1 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">放大</span>
          </button>
        </div>
      </div>

      {/* Main HD Page Canvas (Paper White Frame for 100% PDF Legibility in Light & Dark Mode) */}
      <div
        className={`relative bg-[var(--surface-sunken)] p-3 overflow-auto flex justify-center ${
          compact ? 'max-h-[68vh]' : 'max-h-[76vh]'
        }`}
      >
        {!imgLoaded && !imgError && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-[var(--text-muted)] pointer-events-none">
            正在按需高清渲染第 {safePage} 页…
          </div>
        )}
        {imgError ? (
          <div className="py-12 text-xs text-[var(--error)]">
            第 {safePage} 页渲染失败，请重试或切换其他页码。
          </div>
        ) : (
          <img
            key={`${docId}-${safePage}`}
            src={pageUrl}
            alt={`${meta.filename} 第 ${safePage} 页`}
            onLoad={() => setImgLoaded(true)}
            onError={() => setImgError(true)}
            onClick={() => {
              setZoom(1);
              setLightboxOpen(true);
            }}
            className={`w-full h-auto max-w-[920px] rounded-[6px] bg-white shadow-[var(--shadow-2)] border border-black/10 cursor-zoom-in transition-opacity ${
              imgLoaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}
      </div>

      {/* Quick Page Strip */}
      <div className="px-3 py-2 bg-[var(--bg-soft)] border-t border-[var(--divider)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto">
          {thumbPages.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onPageChange(p)}
              className="px-2 py-0.5 rounded-[5px] text-[11px] font-mono tabular-nums cursor-pointer shrink-0"
              style={
                p === safePage
                  ? { background: 'var(--action)', color: 'var(--on-action)', fontWeight: 700 }
                  : { background: 'var(--surface)', color: 'var(--text-secondary)', border: '1px solid var(--divider)' }
              }
            >
              P.{p}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-[var(--text-muted)] shrink-0">点击图片可全屏缩放</span>
      </div>

      {/* Fullscreen Lightbox */}
      {lightboxOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-[2px] flex flex-col p-4"
          onClick={() => setLightboxOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="flex flex-wrap items-center justify-between gap-2 pb-3 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-xs font-semibold truncate">
              {meta.filename} · 第 {safePage} / {totalPages} 页
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => onPageChange(safePage - 1)}
                className="px-2.5 py-1 rounded-[7px] bg-white/15 hover:bg-white/25 text-xs disabled:opacity-35 cursor-pointer"
              >
                ← 上一页
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => onPageChange(safePage + 1)}
                className="px-2.5 py-1 rounded-[7px] bg-white/15 hover:bg-white/25 text-xs disabled:opacity-35 cursor-pointer"
              >
                下一页 →
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
                className="p-1.5 rounded-[7px] bg-white/15 hover:bg-white/25 cursor-pointer"
                title="缩小"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono w-11 text-center">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.25, +(z + 0.25).toFixed(2)))}
                className="p-1.5 rounded-[7px] bg-white/15 hover:bg-white/25 cursor-pointer"
                title="放大"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                className="px-2.5 py-1 rounded-[7px] bg-white/20 hover:bg-white/30 text-xs font-semibold cursor-pointer"
              >
                Esc 关闭
              </button>
            </div>
          </div>
          <div
            className="flex-1 overflow-auto flex items-start justify-center p-2"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={pageUrl}
              alt={`${meta.filename} 第 ${safePage} 页高清大图`}
              style={{ width: `${Math.round(zoom * 900)}px`, maxWidth: 'none' }}
              className="rounded-[8px] bg-white shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};

/* ==================== Reusable Senior Guide Reader (Hierarchy + Cloze + PDF Sync) ==================== */
interface SeniorGuideReaderProps {
  guide: SeniorGuide;
  searchQuery: string;
  glossary: GlossaryTerm[];
  onAskGpt?: SeniorVaultViewProps['onAskGpt'];
  onRefresh?: () => void;
}

const SeniorGuideReader: React.FC<SeniorGuideReaderProps> = ({
  guide,
  searchQuery,
  glossary,
  onAskGpt,
  onRefresh,
}) => {
  const toast = useToast();
  const [selectedChapterId, setSelectedChapterId] = useState<string>(guide.chapters[0]?.id || '');
  const [viewMode, setViewMode] = useState<'notes' | 'split' | 'pdf'>('notes');
  const [pdfPage, setPdfPage] = useState<number>(guide.chapters[0]?.page_start || 1);
  const [clozeMode, setClozeMode] = useState(false);
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(new Set());
  const [addingKey, setAddingKey] = useState<string | null>(null);

  useEffect(() => {
    const first = guide.chapters[0];
    setSelectedChapterId(first?.id || '');
    setPdfPage(first?.page_start || 1);
    setRevealedKeys(new Set());
  }, [guide.id]);

  const q = searchQuery.trim().toLowerCase();

  const visibleChapters = useMemo(() => {
    if (!q) return guide.chapters;
    return guide.chapters
      .map((ch) => {
        const titleHit = ch.title.toLowerCase().includes(q);
        const sections = ch.sections
          .map((sec) => {
            const headHit = sec.heading.toLowerCase().includes(q);
            if (sec.items && sec.items.length > 0) {
              const items =
                headHit || titleHit
                  ? sec.items
                  : sec.items.filter((it) => it.text.toLowerCase().includes(q));
              return items.length > 0 || headHit
                ? { ...sec, items, points: items.map((it) => it.text) }
                : null;
            }
            const pts = headHit || titleHit ? sec.points : sec.points.filter((p) => p.toLowerCase().includes(q));
            return pts.length > 0 || headHit ? { ...sec, points: pts } : null;
          })
          .filter(Boolean) as SeniorGuide['chapters'][number]['sections'];
        return sections.length > 0 || titleHit ? { ...ch, sections } : null;
      })
      .filter(Boolean) as SeniorGuide['chapters'];
  }, [guide.chapters, q]);

  const activeChapter = useMemo(() => {
    if (visibleChapters.length === 0) return null;
    return visibleChapters.find((c) => c.id === selectedChapterId) || visibleChapters[0];
  }, [visibleChapters, selectedChapterId]);

  const handleSelectChapter = (ch: SeniorGuide['chapters'][number]) => {
    setSelectedChapterId(ch.id);
    if (ch.page_start && ch.page_start > 0) {
      setPdfPage(ch.page_start);
    }
  };

  const jumpToOriginalPage = (p: number) => {
    if (!guide.pdf_doc_id || !p) return;
    setPdfPage(p);
    if (viewMode === 'notes') setViewMode('split');
  };

  const toggleReveal = (key: string) => {
    setRevealedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const addItemToSrs = async (chapterTitle: string, secHeading: string, item: SeniorGuideItem, key: string) => {
    const front = item.lead
      ? item.lead
      : splitClozePoint(item.text)?.lead.replace(/[：:——]+$/, '').trim() || secHeading;
    const back = item.lead ? item.body : splitClozePoint(item.text)?.masked || item.text;
    setAddingKey(key);
    try {
      await api.noteToCard({
        course: guide.course,
        topic: chapterTitle,
        front,
        back,
        source_ref: `${guide.title} · ${chapterTitle}${item.page ? ` P.${item.page}` : ''}`,
      });
      toast('已加入今日 SRS 记忆队列', 'ok');
      onRefresh?.();
    } catch (e: any) {
      toast(e?.message || '加入失败', 'warn');
    } finally {
      setAddingKey(null);
    }
  };

  const renderClozeOrMath = (item: SeniorGuideItem, key: string) => {
    const isRevealed = revealedKeys.has(key);
    const hasStructuredLead = Boolean(item.lead && item.body);
    const fallbackSplit = !hasStructuredLead && clozeMode ? splitClozePoint(item.body) : null;

    if (clozeMode && (hasStructuredLead || fallbackSplit)) {
      const cue = hasStructuredLead ? item.lead : fallbackSplit!.lead;
      const hiddenText = hasStructuredLead ? item.body : fallbackSplit!.masked;
      return (
        <span>
          <strong className="font-semibold text-[var(--text)]">{cue}</strong>
          {hasStructuredLead ? '：' : ' '}
          {isRevealed ? (
            <button
              type="button"
              onClick={() => toggleReveal(key)}
              className="inline text-left rounded px-1.5 py-0.5 cursor-pointer"
              style={{ background: 'var(--success-bg)', color: 'var(--text)' }}
              title="点击重新遮住"
            >
              <MathText text={hiddenText} glossary={glossary} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => toggleReveal(key)}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[6px] border border-dashed text-xs font-medium cursor-pointer"
              style={{
                borderColor: 'var(--action)',
                background: 'var(--action-subtle)',
                color: 'var(--action)',
              }}
            >
              <Eye className="w-3 h-3" />
              <span>点击核对（{hiddenText.length} 字）</span>
            </button>
          )}
        </span>
      );
    }

    if (hasStructuredLead) {
      return (
        <span>
          <strong className="font-semibold text-[var(--text)]">{item.lead}：</strong>
          <span className="text-[var(--text-secondary)]">
            <MathText text={item.body} glossary={glossary} />
          </span>
        </span>
      );
    }

    return <MathText text={item.body} glossary={glossary} />;
  };

  const hasPdf = Boolean(guide.pdf_doc_id);

  return (
    <div className="space-y-4">
      {/* Guide Meta Banner + 3-Way Mode Switcher */}
      <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="px-2 py-0.5 rounded-[6px] text-[11px] font-semibold"
              style={{ background: 'var(--action-subtle)', color: 'var(--action)' }}
            >
              {guide.badge}
            </span>
            <h3 className="text-[15px] font-bold text-[var(--text)]">{guide.title}</h3>
            <span className="text-xs text-[var(--text-muted)]">
              · {guide.chapter_count} 章 · {guide.point_count} 条结构化要点
              {guide.pdf_page_count ? ` · 原件 ${guide.pdf_page_count} 页` : ''}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">{guide.why_pick}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasPdf && (
            <div className="inline-flex rounded-[8px] border border-[var(--divider)] bg-[var(--bg-soft)] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('notes')}
                className="px-2.5 py-1 rounded-[6px] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                style={
                  viewMode === 'notes'
                    ? { background: 'var(--surface)', color: 'var(--action)', fontWeight: 600, boxShadow: 'var(--shadow-1)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>结构化笔记</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('split');
                  if (activeChapter?.page_start) setPdfPage(activeChapter.page_start);
                }}
                className="px-2.5 py-1 rounded-[6px] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                style={
                  viewMode === 'split'
                    ? { background: 'var(--surface)', color: 'var(--action)', fontWeight: 600, boxShadow: 'var(--shadow-1)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>左右对照 PDF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('pdf');
                  if (activeChapter?.page_start) setPdfPage(activeChapter.page_start);
                }}
                className="px-2.5 py-1 rounded-[6px] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                style={
                  viewMode === 'pdf'
                    ? { background: 'var(--surface)', color: 'var(--action)', fontWeight: 600, boxShadow: 'var(--shadow-1)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                <FileText className="w-3.5 h-3.5" />
                <span>原版 PDF 图解</span>
              </button>
            </div>
          )}

          {viewMode !== 'pdf' && (
            <button
              type="button"
              onClick={() => {
                setClozeMode((v) => !v);
                setRevealedKeys(new Set());
              }}
              className="h-8 px-3 rounded-[8px] border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              style={
                clozeMode
                  ? { background: 'var(--attention-bg)', borderColor: 'var(--attention)', color: 'var(--attention)' }
                  : { background: 'var(--bg-soft)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
              }
            >
              {clozeMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{clozeMode ? '关闭挖空遮罩' : '开启关键词挖空背诵'}</span>
            </button>
          )}
        </div>
      </div>

      {visibleChapters.length === 0 ? (
        <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-10 text-center text-sm text-[var(--text-muted)]">
          当前关键词「{searchQuery}」在本份学长精编中无匹配条目。
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 gap-4 items-start ${
            viewMode === 'split'
              ? 'xl:grid-cols-[210px_minmax(0,1fr)_minmax(380px,46%)] lg:grid-cols-[200px_minmax(0,1fr)]'
              : 'lg:grid-cols-[240px_minmax(0,1fr)]'
          }`}
        >
          {/* Left Chapter Rail */}
          <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-2.5 lg:sticky lg:top-16 max-h-[70vh] overflow-y-auto space-y-1">
            <div className="px-2 py-1 text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide flex items-center justify-between">
              <span>章节目录（{visibleChapters.length}）</span>
              {hasPdf && <span className="font-mono text-[10px]">页码同步</span>}
            </div>
            {visibleChapters.map((ch) => {
              const active = activeChapter?.id === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => handleSelectChapter(ch)}
                  className="w-full text-left px-2.5 py-2 rounded-[8px] text-xs transition-colors flex items-center justify-between gap-1.5 cursor-pointer"
                  style={
                    active
                      ? { background: 'var(--action-subtle)', color: 'var(--action)', fontWeight: 600 }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  <span className="truncate">{ch.title}</span>
                  {ch.page_start ? (
                    <span className="text-[10px] font-mono tabular-nums opacity-75 shrink-0">
                      P.{ch.page_start}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Center Structured Hierarchical Notes (shown in 'notes' and 'split') */}
          {viewMode !== 'pdf' && activeChapter && (
            <div className="space-y-3 min-w-0">
              <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-[16px] font-bold text-[var(--text)]">{activeChapter.title}</h4>
                    {activeChapter.page_start && hasPdf && (
                      <button
                        type="button"
                        onClick={() => jumpToOriginalPage(activeChapter.page_start!)}
                        className="px-2 py-0.5 rounded-[6px] border border-[var(--divider)] bg-[var(--bg-soft)] text-[11px] font-mono text-[var(--action)] hover:border-[var(--action)] cursor-pointer"
                        title="在右侧原版 PDF 查看本页完整公式与插图"
                      >
                        原件 P.{activeChapter.page_start}
                        {activeChapter.page_end && activeChapter.page_end > activeChapter.page_start
                          ? `–${activeChapter.page_end}`
                          : ''}
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    已自动缝合 PDF 断行并按多级逻辑分层 · 点击任意条目右侧页码可直达原版图解页
                    {clozeMode ? ' · 挖空模式已开启' : ''}
                  </p>
                </div>
                {onAskGpt && (
                  <button
                    type="button"
                    onClick={() => {
                      const digest = activeChapter.sections
                        .slice(0, 6)
                        .map((s) => `【${s.heading}】\n${s.points.slice(0, 10).join('\n')}`)
                        .join('\n\n')
                        .slice(0, 2600);
                      onAskGpt({
                        displayLabel: `用通俗大白话 + 考场框架梳理《${activeChapter.title}》`,
                        prompt: `请基于学长笔记《${guide.title}》的「${activeChapter.title}」，帮我整理成一张 Mermaid 知识框架图 + 最容易考的 3 个简答/论述采分模板 + 2 个易混对比坑。`,
                        extraContext: digest,
                        preferWide: true,
                      });
                    }}
                    className="h-8 px-3 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    style={{ background: 'var(--action)', color: 'var(--on-action)' }}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>让 AI 画本章脑图与采分模板</span>
                  </button>
                )}
              </div>

              {activeChapter.sections.map((sec) => {
                const items: SeniorGuideItem[] =
                  sec.items && sec.items.length > 0
                    ? sec.items
                    : sec.points.map((pt, idx) => ({
                        id: `${sec.id}-fb-${idx}`,
                        level: 1,
                        kind: 'item',
                        marker: '•',
                        lead: '',
                        body: pt,
                        text: pt,
                        page: sec.page_start || activeChapter.page_start || 1,
                      }));

                return (
                  <section
                    key={sec.id}
                    className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] overflow-hidden"
                  >
                    <div className="px-4 py-2.5 bg-[var(--bg-soft)] border-b border-[var(--divider)] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-1.5 h-4 rounded-full shrink-0"
                          style={{ background: courseDotColor(guide.course) }}
                        />
                        <h5 className="text-[14px] font-bold text-[var(--text)] truncate">{sec.heading}</h5>
                        {sec.page_start && hasPdf && (
                          <button
                            type="button"
                            onClick={() => jumpToOriginalPage(sec.page_start!)}
                            className="px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--divider)] text-[10.5px] font-mono text-[var(--text-muted)] hover:text-[var(--action)] hover:border-[var(--action)] shrink-0 cursor-pointer"
                          >
                            P.{sec.page_start}
                          </button>
                        )}
                      </div>
                      {onAskGpt && (
                        <button
                          type="button"
                          onClick={() =>
                            onAskGpt({
                              displayLabel: `讲透：${sec.heading}`,
                              prompt: `请把学长资料中的「${sec.heading}」用大白话+生活例子讲透，并标出考试最可能怎么出选择题和简答题。`,
                              extraContext: sec.points.slice(0, 16).join('\n').slice(0, 1800),
                            })
                          }
                          className="px-2 py-1 rounded-[6px] text-[11px] font-medium text-[var(--action)] hover:bg-[var(--action-subtle)] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" />
                          问 AI
                        </button>
                      )}
                    </div>

                    <div className="p-4 space-y-2">
                      {items.map((item) => {
                        const rowActions = (
                          <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 flex items-center gap-1 shrink-0 transition-opacity">
                            {hasPdf && item.page > 0 && (
                              <button
                                type="button"
                                onClick={() => jumpToOriginalPage(item.page)}
                                title={`对照原版 PDF 第 ${item.page} 页`}
                                className="px-1.5 py-0.5 rounded-[5px] border border-[var(--divider)] bg-[var(--surface)] text-[10.5px] font-mono text-[var(--text-muted)] hover:text-[var(--action)] hover:border-[var(--action)] cursor-pointer"
                              >
                                P.{item.page}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={addingKey === item.id}
                              onClick={() => addItemToSrs(activeChapter.title, sec.heading, item, item.id)}
                              title="转为今日 SRS 速记卡"
                              className="px-1.5 py-0.5 rounded-[5px] border border-[var(--divider)] bg-[var(--surface)] text-[10.5px] text-[var(--text-muted)] hover:text-[var(--action)] hover:border-[var(--action)] inline-flex items-center gap-0.5 cursor-pointer"
                            >
                              <PlusCircle className="w-3 h-3" />
                              <span>制卡</span>
                            </button>
                          </div>
                        );

                        if (item.kind === 'group') {
                          return (
                            <div
                              key={item.id}
                              className="pt-2.5 first:pt-0 pb-1 border-b border-[var(--divider)]/70 flex items-center justify-between gap-2 group"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {item.marker && (
                                  <span
                                    className="px-1.5 py-0.5 rounded-[5px] text-[11px] font-bold shrink-0"
                                    style={{ background: 'var(--action-subtle)', color: 'var(--action)' }}
                                  >
                                    {item.marker}
                                  </span>
                                )}
                                <span className="text-[14px] font-bold text-[var(--text)]">
                                  <MathText text={item.body} glossary={glossary} />
                                </span>
                              </div>
                              {hasPdf && item.page > 0 && (
                                <button
                                  type="button"
                                  onClick={() => jumpToOriginalPage(item.page)}
                                  className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded text-[10.5px] font-mono text-[var(--text-muted)] hover:text-[var(--action)] cursor-pointer"
                                >
                                  P.{item.page}
                                </button>
                              )}
                            </div>
                          );
                        }

                        if (item.kind === 'subhead') {
                          return (
                            <div
                              key={item.id}
                              className="ml-1.5 pt-1.5 pb-0.5 flex items-start justify-between gap-2 group"
                            >
                              <div className="flex items-start gap-2 min-w-0 flex-1 text-[13.5px] leading-relaxed">
                                {item.marker ? (
                                  <span
                                    className="px-1.5 py-0.2 rounded text-[11px] font-mono font-bold uppercase mt-0.5 shrink-0"
                                    style={{ background: 'var(--bg-alt)', color: 'var(--text)' }}
                                  >
                                    {item.marker}
                                  </span>
                                ) : (
                                  <span
                                    className="w-1.5 h-1.5 rounded-full mt-2 shrink-0"
                                    style={{ background: courseDotColor(guide.course) }}
                                  />
                                )}
                                <div className="min-w-0 flex-1 font-semibold text-[var(--text)]">
                                  {renderClozeOrMath(item, item.id)}
                                </div>
                              </div>
                              {rowActions}
                            </div>
                          );
                        }

                        if (item.kind === 'note') {
                          return (
                            <div
                              key={item.id}
                              className="ml-3.5 px-3 py-2 rounded-[8px] bg-[var(--bg-soft)] border border-[var(--divider)]/75 text-[13px] leading-relaxed text-[var(--text-secondary)] flex items-start justify-between gap-2 group"
                            >
                              <div className="min-w-0 flex-1">{renderClozeOrMath(item, item.id)}</div>
                              {rowActions}
                            </div>
                          );
                        }

                        const isDeep = item.kind === 'subitem' || item.level >= 2;
                        return (
                          <div
                            key={item.id}
                            className={`${
                              item.kind === 'subitem'
                                ? 'ml-7 pl-3 border-l border-[var(--divider)]'
                                : 'ml-3 pl-3 border-l-2'
                            } py-1 rounded-r-[6px] hover:bg-[var(--bg-soft)]/70 flex items-start justify-between gap-2 group transition-colors`}
                            style={
                              item.kind !== 'subitem'
                                ? { borderColor: isDeep ? 'var(--action-subtle)' : courseDotColor(guide.course) }
                                : undefined
                            }
                          >
                            <div className="flex items-start gap-2 min-w-0 flex-1 text-[13.5px] leading-relaxed">
                              <span
                                className="text-[12px] font-semibold mt-0.5 shrink-0 select-none"
                                style={{ color: item.kind === 'subitem' ? 'var(--text-muted)' : 'var(--action)' }}
                              >
                                {item.marker || '•'}
                              </span>
                              <div className="min-w-0 flex-1 text-[var(--text)]">
                                {renderClozeOrMath(item, item.id)}
                              </div>
                            </div>
                            {rowActions}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {/* Right / Full Original HD PDF Pane */}
          {hasPdf && guide.pdf_doc_id && (viewMode === 'split' || viewMode === 'pdf') && (
            <div className={viewMode === 'split' ? 'lg:sticky lg:top-16 min-w-0' : 'min-w-0'}>
              <SeniorPdfPane
                docId={guide.pdf_doc_id}
                page={pdfPage}
                onPageChange={setPdfPage}
                chapterPageStart={activeChapter?.page_start}
                chapterTitle={activeChapter?.title}
                compact={viewMode === 'split'}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/* ==================== Interactive Mindmap Node Component ==================== */
interface MindmapTreeNodeProps {
  node: SeniorMindmapNode;
  depth: number;
  openIds: Set<string>;
  onToggle: (id: string) => void;
  maskLeaves: boolean;
  revealedNodes: Set<string>;
  onRevealNode: (id: string) => void;
  searchQuery: string;
  onAskBranch?: (node: SeniorMindmapNode) => void;
}

const DEPTH_RAIL_COLORS = [
  'var(--action)',
  'var(--dio-mint)',
  'var(--dio-amber)',
  'var(--dio-coral)',
  'var(--divider)',
];

const MindmapTreeNode: React.FC<MindmapTreeNodeProps> = ({
  node,
  depth,
  openIds,
  onToggle,
  maskLeaves,
  revealedNodes,
  onRevealNode,
  searchQuery,
  onAskBranch,
}) => {
  const q = searchQuery.trim().toLowerCase();
  if (q && !nodeMatchesQuery(node, q)) return null;

  const kids = node.children || [];
  const hasKids = kids.length > 0;
  const isOpen = q ? true : openIds.has(node.id);
  const isHit = Boolean(q && node.label.toLowerCase().includes(q));
  const isLeaf = !hasKids;
  const shouldMask = maskLeaves && isLeaf && depth >= 2;
  const isRevealed = revealedNodes.has(node.id);
  const railColor = DEPTH_RAIL_COLORS[Math.min(depth - 1, DEPTH_RAIL_COLORS.length - 1)] || 'var(--divider)';

  return (
    <div className={depth > 1 ? 'ml-4 pl-3 border-l-2' : ''} style={depth > 1 ? { borderColor: railColor } : undefined}>
      <div
        className={`group flex items-start gap-1.5 py-1.5 px-2 rounded-[8px] transition-colors ${
          depth === 1
            ? 'bg-[var(--bg-soft)] border border-[var(--divider)] mt-2.5'
            : 'hover:bg-[var(--bg-soft)]/70'
        }`}
        style={isHit ? { background: 'var(--attention-bg)' } : undefined}
      >
        {hasKids ? (
          <button
            type="button"
            onClick={() => onToggle(node.id)}
            aria-label={isOpen ? '折叠节点' : '展开节点'}
            className="mt-0.5 p-0.5 rounded hover:bg-[var(--bg-alt)] text-[var(--text-muted)] shrink-0 cursor-pointer"
          >
            {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        ) : (
          <span
            className="w-1.5 h-1.5 rounded-full mt-2 ml-1.5 mr-1 shrink-0"
            style={{ background: railColor }}
          />
        )}

        <div className="flex-1 min-w-0 text-[13.5px] leading-snug">
          {shouldMask && !isRevealed ? (
            <button
              type="button"
              onClick={() => onRevealNode(node.id)}
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[6px] border border-dashed text-xs font-medium cursor-pointer"
              style={{
                borderColor: 'var(--action)',
                background: 'var(--action-subtle)',
                color: 'var(--action)',
              }}
            >
              <Eye className="w-3 h-3" />
              <span>点击回忆叶节点（{node.label.length} 字）</span>
            </button>
          ) : (
            <span
              onClick={() => {
                if (shouldMask) onRevealNode(node.id);
                else if (hasKids) onToggle(node.id);
              }}
              className={`cursor-pointer ${
                depth === 1
                  ? 'font-bold text-[14px] text-[var(--text)]'
                  : depth === 2
                  ? 'font-semibold text-[var(--text)]'
                  : 'text-[var(--text-secondary)]'
              }`}
              style={
                shouldMask && isRevealed
                  ? { background: 'var(--success-bg)', padding: '1px 6px', borderRadius: '5px' }
                  : undefined
              }
            >
              {node.label}
            </span>
          )}
          {hasKids && (
            <span className="ml-2 text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
              {kids.length}
            </span>
          )}
        </div>

        {depth <= 2 && onAskBranch && (
          <button
            type="button"
            onClick={() => onAskBranch(node)}
            className="opacity-0 group-hover:opacity-100 focus:opacity-100 px-2 py-0.5 rounded-[6px] text-[11px] font-medium text-[var(--action)] hover:bg-[var(--action-subtle)] inline-flex items-center gap-1 shrink-0 cursor-pointer transition-opacity"
          >
            <Sparkles className="w-3 h-3" />
            <span>讲透</span>
          </button>
        )}
      </div>

      {hasKids && isOpen && (
        <div className="mt-0.5">
          {kids.map((child) => (
            <MindmapTreeNode
              key={child.id}
              node={child}
              depth={depth + 1}
              openIds={openIds}
              onToggle={onToggle}
              maskLeaves={maskLeaves}
              revealedNodes={revealedNodes}
              onRevealNode={onRevealNode}
              searchQuery={searchQuery}
              onAskBranch={onAskBranch}
            />
          ))}
        </div>
      )}
    </div>
  );
};

/* ==================== Main SeniorVaultView ==================== */
export const SeniorVaultView: React.FC<SeniorVaultViewProps> = ({
  data,
  initialCourse,
  glossary,
  onCourseChange,
  onAskGpt,
  onRefresh,
}) => {
  const toast = useToast();

  const normalizedInitial: CourseName = CORE_COURSES.includes(initialCourse) ? initialCourse : '认知心理学';
  const [course, setCourse] = useState<CourseName>(normalizedInitial);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCuratedPanel, setShowCuratedPanel] = useState(false);
  const [showErrataPanel, setShowErrataPanel] = useState(false);

  // Per-course sub-mode state
  const [cogMode, setCogMode] = useState<CogMode>('mindmaps');
  const [devMode, setDevMode] = useState<DevMode>('fills');
  const [psyMode, setPsyMode] = useState<PsyMode>('formulas');

  // Cognitive Mindmaps state
  const [selectedMapId, setSelectedMapId] = useState<string>('');
  const [mapViewStyle, setMapViewStyle] = useState<'tree' | 'mermaid'>('tree');
  const [mermaidBranch, setMermaidBranch] = useState<number | 'overview'>('overview');
  const [openNodeIds, setOpenNodeIds] = useState<Set<string>>(new Set());
  const [maskMindmapLeaves, setMaskMindmapLeaves] = useState(false);
  const [revealedMapNodes, setRevealedMapNodes] = useState<Set<string>>(new Set());

  // Dev 131 Fill Drills state
  const [fillProgress, setFillProgress] = useState<Record<string, FillStatus>>(() =>
    readJsonStorage<Record<string, FillStatus>>(FILL_STORAGE_KEY, {})
  );
  const [fillChapter, setFillChapter] = useState<string>('全部章节');
  const [fillFilter, setFillFilter] = useState<'all' | 'unmastered' | 'wrong'>('all');
  const [fillLayout, setFillLayout] = useState<'sprint' | 'list'>('sprint');
  const [fillOrderSeed, setFillOrderSeed] = useState(0);
  const [sprintIdx, setSprintIdx] = useState(0);
  const [sprintInput, setSprintInput] = useState('');
  const [sprintResult, setSprintResult] = useState<'idle' | 'correct' | 'wrong' | 'revealed'>('idle');
  const [sprintShowHint, setSprintShowHint] = useState(false);
  const [listRevealedFills, setListRevealedFills] = useState<Set<string>>(new Set());

  // Dev 264 Definition Flashcards state
  const [defKnown, setDefKnown] = useState<Record<string, boolean>>(() =>
    readJsonStorage<Record<string, boolean>>(DEF_STORAGE_KEY, {})
  );
  const [defChapter, setDefChapter] = useState<string>('全部章节');
  const [defFilter, setDefFilter] = useState<'all' | 'unknown' | 'known'>('all');
  const [defShuffleSeed, setDefShuffleSeed] = useState(0);
  const [defRevealAll, setDefRevealAll] = useState(false);
  const [defFlippedIds, setDefFlippedIds] = useState<Set<string>>(new Set());
  const [defPage, setDefPage] = useState(1);
  const [defAddingId, setDefAddingId] = useState<string | null>(null);
  const [showChaPdf, setShowChaPdf] = useState(false);
  const [chaPdfPage, setChaPdfPage] = useState(1);

  // Dev Timeline state
  const [timelineShowMermaid, setTimelineShowMermaid] = useState(false);
  const [timelineMaskExam, setTimelineMaskExam] = useState(false);
  const [timelineRevealedStages, setTimelineRevealedStages] = useState<Set<number>>(new Set());

  // Psychometrics Formulas & Matrix state
  const [formulaBlindMode, setFormulaBlindMode] = useState(false);
  const [revealedFormulas, setRevealedFormulas] = useState<Set<string>>(new Set());
  const [matrixMaskFeature, setMatrixMaskFeature] = useState(false);
  const [revealedMatrixRows, setRevealedMatrixRows] = useState<Set<string>>(new Set());
  const [selectedPsyGuideId, setSelectedPsyGuideId] = useState<string>('guide-psy-note13');

  // Sync with rail course changes
  useEffect(() => {
    if (CORE_COURSES.includes(initialCourse)) {
      setCourse(initialCourse);
    }
  }, [initialCourse]);

  const switchCourse = (c: CourseName) => {
    setCourse(c);
    setSearchQuery('');
    onCourseChange?.(c);
  };

  // Initialize first mindmap when data arrives
  const mindmaps = data?.mindmaps || [];
  const activeMindmap = useMemo(
    () => mindmaps.find((m) => m.id === selectedMapId) || mindmaps[0] || null,
    [mindmaps, selectedMapId]
  );

  useEffect(() => {
    if (activeMindmap) {
      setSelectedMapId(activeMindmap.id);
      setOpenNodeIds(collectDefaultOpenIds(activeMindmap.tree, 2));
      setRevealedMapNodes(new Set());
      setMermaidBranch('overview');
    }
  }, [activeMindmap?.id]);

  // Persist mastery progress
  const updateFillStatus = (id: string, status: FillStatus | null) => {
    setFillProgress((prev) => {
      const next = { ...prev };
      if (status === null) delete next[id];
      else next[id] = status;
      writeJsonStorage(FILL_STORAGE_KEY, next);
      return next;
    });
  };

  const toggleDefKnown = (id: string) => {
    setDefKnown((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = true;
      writeJsonStorage(DEF_STORAGE_KEY, next);
      return next;
    });
  };

  const curatedInfo = data?.curated_index?.[course];
  const courseErrata = useMemo(
    () => (data?.errata || []).filter((e) => e.course === course),
    [data?.errata, course]
  );
  const allErrata = data?.errata || [];

  const cogGuide = useMemo(() => (data?.guides || []).find((g) => g.id === 'guide-cog-rv') || null, [data?.guides]);
  const devGuide = useMemo(() => (data?.guides || []).find((g) => g.id === 'guide-dev-outline') || null, [data?.guides]);
  const psyGuides = useMemo(
    () => (data?.guides || []).filter((g) => g.course === '心理测量'),
    [data?.guides]
  );
  const activePsyGuide = useMemo(
    () => psyGuides.find((g) => g.id === selectedPsyGuideId) || psyGuides[0] || null,
    [psyGuides, selectedPsyGuideId]
  );

  // Fill drills filtered list
  const allFills = data?.fill_drills || [];
  const fillChapters = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of allFills) {
      map.set(f.chapter, (map.get(f.chapter) || 0) + 1);
    }
    return Array.from(map.entries());
  }, [allFills]);

  const filteredFills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = allFills.filter((f) => {
      if (fillChapter !== '全部章节' && f.chapter !== fillChapter) return false;
      const st = fillProgress[f.id];
      if (fillFilter === 'unmastered' && st === 'mastered') return false;
      if (fillFilter === 'wrong' && st !== 'wrong') return false;
      if (q) {
        const hay = `${f.prompt} ${f.answer} ${(f.aliases || []).join(' ')} ${f.hint} ${f.chapter}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (fillOrderSeed > 0) {
      list = [...list].sort((a, b) => {
        const ha = Math.sin(a.num * 9301 + fillOrderSeed * 49297);
        const hb = Math.sin(b.num * 9301 + fillOrderSeed * 49297);
        return ha - hb;
      });
    }
    return list;
  }, [allFills, fillChapter, fillFilter, fillProgress, searchQuery, fillOrderSeed]);

  useEffect(() => {
    setSprintIdx(0);
    setSprintInput('');
    setSprintResult('idle');
    setSprintShowHint(false);
  }, [fillChapter, fillFilter, fillOrderSeed, searchQuery]);

  const currentSprintDrill = filteredFills[Math.min(sprintIdx, Math.max(0, filteredFills.length - 1))] || null;
  const fillMasteredCount = useMemo(
    () => allFills.filter((f) => fillProgress[f.id] === 'mastered').length,
    [allFills, fillProgress]
  );
  const fillWrongCount = useMemo(
    () => allFills.filter((f) => fillProgress[f.id] === 'wrong').length,
    [allFills, fillProgress]
  );

  // Def cards filtered list
  const allDefs = data?.def_cards || [];
  const defChapters = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of allDefs) {
      map.set(d.chapter, (map.get(d.chapter) || 0) + 1);
    }
    return Array.from(map.entries());
  }, [allDefs]);

  const filteredDefs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = allDefs.filter((d) => {
      if (defChapter !== '全部章节' && d.chapter !== defChapter) return false;
      const known = Boolean(defKnown[d.id]);
      if (defFilter === 'known' && !known) return false;
      if (defFilter === 'unknown' && known) return false;
      if (q) {
        const hay = `${d.term} ${d.definition} ${d.chapter} ${d.source}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (defShuffleSeed > 0) {
      list = [...list].sort((a, b) => {
        const ha = Math.sin(a.id.charCodeAt(a.id.length - 1) * 7919 + a.term.charCodeAt(0) + defShuffleSeed * 104729);
        const hb = Math.sin(b.id.charCodeAt(b.id.length - 1) * 7919 + b.term.charCodeAt(0) + defShuffleSeed * 104729);
        return ha - hb;
      });
    }
    return list;
  }, [allDefs, defChapter, defFilter, defKnown, searchQuery, defShuffleSeed]);

  useEffect(() => {
    setDefPage(1);
  }, [defChapter, defFilter, searchQuery, defShuffleSeed]);

  const DEF_PAGE_SIZE = 24;
  const defTotalPages = Math.max(1, Math.ceil(filteredDefs.length / DEF_PAGE_SIZE));
  const pagedDefs = useMemo(
    () => filteredDefs.slice((defPage - 1) * DEF_PAGE_SIZE, defPage * DEF_PAGE_SIZE),
    [filteredDefs, defPage]
  );
  const defKnownCount = useMemo(() => allDefs.filter((d) => defKnown[d.id]).length, [allDefs, defKnown]);

  // Filtered formulas for Psychometrics
  const filteredFormulas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = data?.formula_cards || [];
    if (!q) return list;
    return list.filter((f) =>
      `${f.category} ${f.title} ${f.formula} ${f.steps.join(' ')} ${f.trap}`.toLowerCase().includes(q)
    );
  }, [data?.formula_cards, searchQuery]);

  // Mermaid snippet for active cognitive mindmap
  const mindmapMermaidObj = useMemo(() => {
    if (!activeMindmap || mapViewStyle !== 'mermaid') return null;
    return buildMindmapMermaid(activeMindmap, mermaidBranch);
  }, [activeMindmap, mapViewStyle, mermaidBranch]);

  const devTimelineMermaid = useMemo(() => {
    if (!data?.dev_timeline?.length || !timelineShowMermaid) return '';
    return buildDevTimelineMermaid(data.dev_timeline);
  }, [data?.dev_timeline, timelineShowMermaid]);

  if (!data) {
    return (
      <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-10 text-center space-y-2">
        <Layers className="w-8 h-8 mx-auto text-[var(--text-muted)]" />
        <div className="text-sm font-semibold text-[var(--text)]">正在载入学长宝典数据包…</div>
        <div className="text-xs text-[var(--text-muted)]">若持续未加载，请刷新或检查后端 `/api/senior-vault` 接口。</div>
      </div>
    );
  }

  const submitSprintCheck = () => {
    if (!currentSprintDrill) return;
    if (!sprintInput.trim()) {
      setSprintResult('revealed');
      return;
    }
    if (checkFillMatch(sprintInput, currentSprintDrill)) {
      setSprintResult('correct');
      updateFillStatus(currentSprintDrill.id, 'mastered');
    } else {
      setSprintResult('wrong');
      updateFillStatus(currentSprintDrill.id, 'wrong');
    }
  };

  const goSprintStep = (delta: number) => {
    if (filteredFills.length === 0) return;
    const next = (sprintIdx + delta + filteredFills.length) % filteredFills.length;
    setSprintIdx(next);
    setSprintInput('');
    setSprintResult('idle');
    setSprintShowHint(false);
  };

  const addDefToSrs = async (card: SeniorDefCard) => {
    setDefAddingId(card.id);
    try {
      await api.noteToCard({
        course: card.course,
        topic: card.chapter,
        front: card.term,
        back: card.definition,
        source_ref: `${card.source} · ${card.chapter}`,
      });
      toast(`已将「${card.term}」加入今日 SRS 复习卡`, 'ok');
      onRefresh?.();
    } catch (e: any) {
      toast(e?.message || '加入失败', 'warn');
    } finally {
      setDefAddingId(null);
    }
  };

  const addFillToSrs = async (drill: SeniorFillDrill) => {
    try {
      await api.noteToCard({
        course: drill.course,
        topic: drill.chapter,
        front: drill.prompt,
        back: `${drill.answer}${drill.hint ? `（提示：${drill.hint}）` : ''}`,
        source_ref: `发展心理学 131 填空靶场 · #${drill.num}`,
      });
      toast(`已将填空 #${drill.num} 加入今日 SRS 复习卡`, 'ok');
      onRefresh?.();
    } catch (e: any) {
      toast(e?.message || '加入失败', 'warn');
    }
  };

  const courseStatsText =
    course === '认知心理学'
      ? `14 张 XMind 交互脑图（${mindmaps.reduce((a, m) => a + m.node_count, 0)} 节点） · 猹猹 2022-RV 10 章双语精编`
      : course === '发展心理学'
      ? `131 题概念填空靶场 · 264 张查一畅名解翻牌 · 5 阶段时间轴 · 金楠/周边 12 章提纲`
      : `8 组高频手算公式 3 步卡 · 11 类经典量表矩阵 · 13 页考前速通 + 猹猹 16 章 RV`;

  return (
    <div className="space-y-4">
      {/* ==================== Top Editorial Header ==================== */}
      <section className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Layers className="w-5 h-5 shrink-0" style={{ color: 'var(--action)' }} />
              <h1 className="text-[19px] font-bold tracking-tight text-[var(--text)]">
                学长历年王牌宝典 · 可视化记忆工坊
              </h1>
              <span
                className="px-2 py-0.5 rounded-[6px] text-[11px] font-semibold"
                style={{ background: 'var(--success-bg)', color: 'var(--success)' }}
              >
                77 份原件精选去重 · 5 处勘误已纠偏
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)]">{courseStatsText}</p>
          </div>

          {/* Course Switcher Pills */}
          <div className="flex items-center gap-1.5 bg-[var(--bg-soft)] p-1 rounded-[10px] border border-[var(--divider)]">
            {CORE_COURSES.map((c) => {
              const active = course === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => switchCourse(c)}
                  className="px-3 py-1.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  style={
                    active
                      ? { background: 'var(--surface)', color: 'var(--text)', boxShadow: 'var(--shadow-1)' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  <span className="w-2 h-2 rounded-full" style={{ background: courseDotColor(c) }} />
                  <span>{c}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Search + Curated Selection & Errata Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-[var(--divider)]">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`搜索${course}的脑图节点、填空、名解、公式或章节…`}
              className="w-full h-8 pl-8 pr-8 rounded-[8px] border border-[var(--divider)] bg-[var(--bg-soft)] text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--action)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="清空搜索"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCuratedPanel((v) => !v);
                if (!showCuratedPanel) setShowErrataPanel(false);
              }}
              className="h-8 px-3 rounded-[8px] border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              style={
                showCuratedPanel
                  ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)' }
                  : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
              }
            >
              <Compass className="w-3.5 h-3.5" />
              <span>本科精选理由（为什么选这几份）</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showCuratedPanel ? 'rotate-180' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => {
                setShowErrataPanel((v) => !v);
                if (!showErrataPanel) setShowCuratedPanel(false);
              }}
              className="h-8 px-3 rounded-[8px] border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              style={
                showErrataPanel
                  ? { background: 'var(--error-bg)', borderColor: 'var(--error)', color: 'var(--error)' }
                  : { background: 'var(--attention-bg)', borderColor: 'var(--attention)', color: 'var(--attention)' }
              }
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>
                旧资料勘误避坑（本科 {courseErrata.length} / 全三科 {allErrata.length}）
              </span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showErrataPanel ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </div>

        {/* Collapsible Curated Index Panel */}
        {showCuratedPanel && curatedInfo && (
          <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--bg-soft)] p-4 space-y-3 animate-rise">
            <div className="text-[13px] font-semibold text-[var(--text)]">
              📌 {course} · 客观选材结论：{curatedInfo.verdict}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {curatedInfo.must_use.map((m, i) => (
                <div
                  key={m.name}
                  className="rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold text-[var(--action)]">TOP {i + 1}</span>
                    <span
                      className="px-1.5 py-0.5 rounded text-[10.5px] font-semibold"
                      style={{ background: 'var(--action-subtle)', color: 'var(--action)' }}
                    >
                      {m.role}
                    </span>
                  </div>
                  <div className="text-[13px] font-bold text-[var(--text)]">{m.name}</div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{m.reason}</p>
                </div>
              ))}
            </div>
            {curatedInfo.skip_or_secondary.length > 0 && (
              <div className="pt-2 border-t border-[var(--divider)] text-xs text-[var(--text-muted)] space-y-1">
                <div className="font-semibold text-[var(--text-secondary)]">已帮你过滤 / 无需重复刷的资料：</div>
                {curatedInfo.skip_or_secondary.map((s, i) => (
                  <div key={i}>• {s}</div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Collapsible Errata Red-Card Panel */}
        {showErrataPanel && (
          <div className="rounded-[10px] border p-4 space-y-3 animate-rise" style={{ background: 'var(--error-bg)', borderColor: 'var(--error)' }}>
            <div className="flex items-center justify-between gap-2">
              <div className="text-[13px] font-bold flex items-center gap-1.5" style={{ color: 'var(--error)' }}>
                <AlertTriangle className="w-4 h-4" />
                <span>历年学长资料实测勘误红牌（务必先看，避免背反）</span>
              </div>
              <span className="text-[11px] text-[var(--text-secondary)]">
                以下 {allErrata.length} 处均已与本学期讲义/权威教材核实，本科优先置顶
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[...courseErrata, ...allErrata.filter((e) => e.course !== course)].map((err) => {
                const isCurr = err.course === course;
                return (
                  <div
                    key={err.id}
                    className="rounded-[8px] border bg-[var(--surface)] p-3 space-y-1.5"
                    style={{ borderColor: isCurr ? 'var(--error)' : 'var(--divider)' }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-[var(--text)]">{err.course}</span>
                      <span className="text-[var(--text-muted)] truncate">{err.source_doc}</span>
                    </div>
                    <div className="text-xs leading-relaxed" style={{ color: 'var(--error)' }}>
                      <strong>❌ 旧资料误写：</strong>
                      {err.wrong}
                    </div>
                    <div className="text-xs leading-relaxed" style={{ color: 'var(--success)' }}>
                      <strong>✅ 权威纠偏：</strong>
                      {err.correct}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* ==================== COGNITIVE PSYCHOLOGY WORKSPACE ==================== */}
      {course === '认知心理学' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCogMode('mindmaps')}
              className="h-9 px-3.5 rounded-[8px] border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              style={
                cogMode === 'mindmaps'
                  ? { background: 'var(--action)', borderColor: 'var(--action)', color: 'var(--on-action)' }
                  : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
              }
            >
              <Network className="w-3.5 h-3.5" />
              <span>14 章 XMind 交互记忆脑图（{mindmaps.length}）</span>
            </button>
            <button
              type="button"
              onClick={() => setCogMode('guide')}
              className="h-9 px-3.5 rounded-[8px] border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              style={
                cogMode === 'guide'
                  ? { background: 'var(--action)', borderColor: 'var(--action)', color: 'var(--on-action)' }
                  : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
              }
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>猹猹《认知心理学-2022-RV》分章精读</span>
            </button>
          </div>

          {cogMode === 'mindmaps' && activeMindmap && (
            <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-4 items-start">
              {/* 14-Chapter Mindmap Selector */}
              <aside className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-2.5 lg:sticky lg:top-16 max-h-[72vh] overflow-y-auto space-y-1">
                <div className="px-2 py-1 text-[11px] font-semibold text-[var(--text-muted)]">
                  全 14 份 XMind 脑图（按章覆盖）
                </div>
                {mindmaps.map((m) => {
                  const active = m.id === activeMindmap.id;
                  const hitCount = searchQuery.trim()
                    ? nodeMatchesQuery(m.tree, searchQuery.trim().toLowerCase())
                      ? 1
                      : 0
                    : -1;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMapId(m.id)}
                      className="w-full text-left px-2.5 py-2 rounded-[8px] text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      style={
                        active
                          ? { background: 'var(--action-subtle)', color: 'var(--action)', fontWeight: 600 }
                          : hitCount === 0
                          ? { color: 'var(--text-muted)', opacity: 0.45 }
                          : { color: 'var(--text-secondary)' }
                      }
                    >
                      <div className="min-w-0">
                        <div className="text-[10.5px] font-mono opacity-75">{m.chapter_no}</div>
                        <div className="truncate">{m.title}</div>
                      </div>
                      <span className="px-1.5 py-0.5 rounded bg-[var(--bg-soft)] text-[10.5px] font-mono tabular-nums shrink-0">
                        {m.node_count}
                      </span>
                    </button>
                  );
                })}
              </aside>

              {/* Active Mindmap Canvas */}
              <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] overflow-hidden min-w-0">
                <div className="px-5 py-3.5 border-b border-[var(--divider)] bg-[var(--bg-soft)] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className="px-2 py-0.5 rounded-[6px] text-[11px] font-mono font-bold"
                        style={{ background: 'var(--dio-mint-tint)', color: 'var(--dio-mint-deep)' }}
                      >
                        {activeMindmap.chapter_no}
                      </span>
                      <h3 className="text-[16px] font-bold text-[var(--text)]">{activeMindmap.title}</h3>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      {activeMindmap.subtitle} · 共 {activeMindmap.node_count} 个知识节点
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* View mode switch: Tree vs Mermaid Vector */}
                    <div className="inline-flex rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] p-0.5">
                      <button
                        type="button"
                        onClick={() => setMapViewStyle('tree')}
                        className="px-2.5 py-1 rounded-[6px] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        style={
                          mapViewStyle === 'tree'
                            ? { background: 'var(--action-subtle)', color: 'var(--action)', fontWeight: 600 }
                            : { color: 'var(--text-secondary)' }
                        }
                      >
                        <GitBranch className="w-3.5 h-3.5" />
                        <span>交互大纲树</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMapViewStyle('mermaid')}
                        className="px-2.5 py-1 rounded-[6px] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        style={
                          mapViewStyle === 'mermaid'
                            ? { background: 'var(--action-subtle)', color: 'var(--action)', fontWeight: 600 }
                            : { color: 'var(--text-secondary)' }
                        }
                      >
                        <Network className="w-3.5 h-3.5" />
                        <span>矢量导图 (PNG)</span>
                      </button>
                    </div>

                    {mapViewStyle === 'tree' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setOpenNodeIds(collectAllOpenIds(activeMindmap.tree))}
                          className="h-7 px-2.5 rounded-[7px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] hover:border-[var(--control-border)] cursor-pointer"
                        >
                          全部展开
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpenNodeIds(collectDefaultOpenIds(activeMindmap.tree, 2))}
                          className="h-7 px-2.5 rounded-[7px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] hover:border-[var(--control-border)] cursor-pointer"
                        >
                          收至二级
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMaskMindmapLeaves((v) => !v);
                            setRevealedMapNodes(new Set());
                          }}
                          className="h-7 px-2.5 rounded-[7px] border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={
                            maskMindmapLeaves
                              ? { background: 'var(--attention-bg)', borderColor: 'var(--attention)', color: 'var(--attention)' }
                              : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                          }
                        >
                          {maskMindmapLeaves ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          <span>{maskMindmapLeaves ? '显示叶节点' : '遮罩叶节点自测'}</span>
                        </button>
                      </>
                    )}

                    {onAskGpt && (
                      <button
                        type="button"
                        onClick={() =>
                          onAskGpt({
                            displayLabel: `串讲脑图：${activeMindmap.title}`,
                            prompt: `请把学长整理的《${activeMindmap.title}》思维导图串成一个好记的因果故事，挑出最容易考的 3 个实验范式与易混理论对比。`,
                            extraContext: serializeMindmapBranch(activeMindmap.tree, 0, 75),
                            preferWide: true,
                          })
                        }
                        className="h-7 px-2.5 rounded-[7px] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        style={{ background: 'var(--action)', color: 'var(--on-action)' }}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>AI 串讲全章</span>
                      </button>
                    )}
                  </div>
                </div>

                {mapViewStyle === 'tree' ? (
                  <div className="p-4 sm:p-5">
                    {(activeMindmap.tree.children || []).map((branch) => (
                      <MindmapTreeNode
                        key={branch.id}
                        node={branch}
                        depth={1}
                        openIds={openNodeIds}
                        onToggle={(id) =>
                          setOpenNodeIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(id)) next.delete(id);
                            else next.add(id);
                            return next;
                          })
                        }
                        maskLeaves={maskMindmapLeaves}
                        revealedNodes={revealedMapNodes}
                        onRevealNode={(id) =>
                          setRevealedMapNodes((prev) => {
                            const next = new Set(prev);
                            if (next.has(id)) next.delete(id);
                            else next.add(id);
                            return next;
                          })
                        }
                        searchQuery={searchQuery}
                        onAskBranch={
                          onAskGpt
                            ? (branchNode) =>
                                onAskGpt({
                                  displayLabel: `讲透分支：${branchNode.label}`,
                                  prompt: `请用清晰逻辑+实验例子讲透认知心理学《${activeMindmap.title}》中的「${branchNode.label}」这一分支，并给出考场答题关键词。`,
                                  extraContext: serializeMindmapBranch(branchNode, 0, 45),
                                })
                            : undefined
                        }
                      />
                    ))}
                  </div>
                ) : (
                  <div className="p-4 sm:p-5 space-y-3">
                    {/* Branch pills so big mindmaps render ultra-crisp */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-[var(--text-muted)] mr-1">切换视角：</span>
                      <button
                        type="button"
                        onClick={() => setMermaidBranch('overview')}
                        className="px-2.5 py-1 rounded-[7px] border text-xs font-medium cursor-pointer"
                        style={
                          mermaidBranch === 'overview'
                            ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)', fontWeight: 600 }
                            : { background: 'var(--bg-soft)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                        }
                      >
                        全章骨架总览 (L1–L2)
                      </button>
                      {(activeMindmap.tree.children || []).map((br, idx) => (
                        <button
                          key={br.id}
                          type="button"
                          onClick={() => setMermaidBranch(idx)}
                          className="px-2.5 py-1 rounded-[7px] border text-xs font-medium cursor-pointer max-w-[200px] truncate"
                          style={
                            mermaidBranch === idx
                              ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)', fontWeight: 600 }
                              : { background: 'var(--bg-soft)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                          }
                          title={br.label}
                        >
                          分支 {idx + 1}: {br.label}
                        </button>
                      ))}
                    </div>

                    {mindmapMermaidObj && (
                      <div className="space-y-2">
                        {mindmapMermaidObj.truncated && (
                          <div className="text-[11.5px] text-[var(--text-muted)]">
                            提示：为保证矢量清晰度，当前画布渲染前 {mindmapMermaidObj.renderedNodes} 个核心节点；点击上方具体分支标签可查看该分支完整细节。
                          </div>
                        )}
                        <RichAiMessage
                          text={`\`\`\`mermaid\n${mindmapMermaidObj.code}\n\`\`\``}
                          glossary={glossary}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {cogMode === 'guide' && cogGuide && (
            <SeniorGuideReader
              guide={cogGuide}
              searchQuery={searchQuery}
              glossary={glossary}
              onAskGpt={onAskGpt}
              onRefresh={onRefresh}
            />
          )}
        </div>
      )}

      {/* ==================== DEVELOPMENTAL PSYCHOLOGY WORKSPACE ==================== */}
      {course === '发展心理学' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'fills', label: `131 题概念填空靶场 (${fillMasteredCount}/${allFills.length})`, icon: <ListChecks className="w-3.5 h-3.5" /> },
                { key: 'defs', label: `查一畅 264 名解翻牌 (${defKnownCount}/${allDefs.length})`, icon: <Layers className="w-3.5 h-3.5" /> },
                { key: 'timeline', label: '毕生发展 5 阶段时间轴', icon: <Clock className="w-3.5 h-3.5" /> },
                { key: 'guide', label: '金楠/周边《课程提纲》12 章', icon: <BookOpen className="w-3.5 h-3.5" /> },
              ] as { key: DevMode; label: string; icon: React.ReactNode }[]
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setDevMode(item.key)}
                className="h-9 px-3.5 rounded-[8px] border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                style={
                  devMode === item.key
                    ? { background: 'var(--action)', borderColor: 'var(--action)', color: 'var(--on-action)' }
                    : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                }
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          {/* 1. 131-Item Fill-in-the-Blank Drill Arena */}
          {devMode === 'fills' && (
            <div className="space-y-4">
              {/* Progress + Filter Bar */}
              <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1 flex-1 min-w-[220px]">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--text)]">
                        发展心理学客观题直击靶场（专为 70 分选择/判断/填空提分）
                      </span>
                      <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                        已掌握 {fillMasteredCount} / {allFills.length}（{Math.round((fillMasteredCount / Math.max(1, allFills.length)) * 100)}%）
                        {fillWrongCount > 0 ? ` · 错题 ${fillWrongCount}` : ''}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--bg-alt)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.round((fillMasteredCount / Math.max(1, allFills.length)) * 100)}%`,
                          background: 'var(--success)',
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="inline-flex rounded-[8px] border border-[var(--divider)] bg-[var(--bg-soft)] p-0.5">
                      <button
                        type="button"
                        onClick={() => setFillLayout('sprint')}
                        className="px-2.5 py-1 rounded-[6px] text-xs font-medium cursor-pointer"
                        style={
                          fillLayout === 'sprint'
                            ? { background: 'var(--surface)', color: 'var(--action)', fontWeight: 600 }
                            : { color: 'var(--text-secondary)' }
                        }
                      >
                        逐题闯关
                      </button>
                      <button
                        type="button"
                        onClick={() => setFillLayout('list')}
                        className="px-2.5 py-1 rounded-[6px] text-xs font-medium cursor-pointer"
                        style={
                          fillLayout === 'list'
                            ? { background: 'var(--surface)', color: 'var(--action)', fontWeight: 600 }
                            : { color: 'var(--text-secondary)' }
                        }
                      >
                        列表速刷
                      </button>
                    </div>

                    {(['all', 'unmastered', 'wrong'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFillFilter(f)}
                        className="h-7 px-2.5 rounded-[7px] border text-xs font-medium cursor-pointer"
                        style={
                          fillFilter === f
                            ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)', fontWeight: 600 }
                            : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                        }
                      >
                        {f === 'all' ? '全部' : f === 'unmastered' ? '未掌握' : `错题 (${fillWrongCount})`}
                      </button>
                    ))}

                    <button
                      type="button"
                      onClick={() => setFillOrderSeed((s) => (s === 0 ? Date.now() : 0))}
                      className="h-7 px-2.5 rounded-[7px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
                      style={fillOrderSeed > 0 ? { borderColor: 'var(--action)', color: 'var(--action)' } : undefined}
                    >
                      <Shuffle className="w-3 h-3" />
                      <span>{fillOrderSeed > 0 ? '已乱序' : '乱序'}</span>
                    </button>
                  </div>
                </div>

                {/* Chapter filter pills */}
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--divider)]">
                  <button
                    type="button"
                    onClick={() => setFillChapter('全部章节')}
                    className="px-2.5 py-1 rounded-[7px] border text-xs font-medium cursor-pointer"
                    style={
                      fillChapter === '全部章节'
                        ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)', fontWeight: 600 }
                        : { background: 'var(--bg-soft)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                    }
                  >
                    全部章节 ({allFills.length})
                  </button>
                  {fillChapters.map(([ch, cnt]) => {
                    const isGender = ch.includes('性别');
                    const active = fillChapter === ch;
                    return (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => setFillChapter(ch)}
                        className="px-2.5 py-1 rounded-[7px] border text-xs font-medium cursor-pointer inline-flex items-center gap-1"
                        style={
                          active
                            ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)', fontWeight: 600 }
                            : isGender
                            ? { background: 'var(--attention-bg)', borderColor: 'var(--attention)', color: 'var(--attention)' }
                            : { background: 'var(--bg-soft)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                        }
                        title={isGender ? '重点补齐本学期课堂讲义空白的高频章节' : undefined}
                      >
                        <span>{ch}</span>
                        <span className="font-mono text-[10.5px] opacity-80">({cnt})</span>
                        {isGender && <span className="text-[10px] font-bold">★补缺</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              {filteredFills.length === 0 ? (
                <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-10 text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 mx-auto" style={{ color: 'var(--success)' }} />
                  <div className="text-sm font-semibold text-[var(--text)]">当前筛选条件下没有剩余题目！</div>
                  <button
                    type="button"
                    onClick={() => {
                      setFillFilter('all');
                      setFillChapter('全部章节');
                    }}
                    className="px-3 py-1.5 rounded-[8px] border border-[var(--divider)] text-xs font-medium text-[var(--action)] cursor-pointer"
                  >
                    查看全部 131 题
                  </button>
                </div>
              ) : fillLayout === 'sprint' && currentSprintDrill ? (
                <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-6 max-w-3xl mx-auto space-y-5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className="px-2 py-0.5 rounded-[6px] font-mono font-bold"
                        style={{ background: 'var(--dio-coral-tint)', color: 'var(--dio-coral-deep)' }}
                      >
                        #{currentSprintDrill.num}
                      </span>
                      <span className="font-semibold text-[var(--text-secondary)]">{currentSprintDrill.chapter}</span>
                      {fillProgress[currentSprintDrill.id] === 'mastered' && (
                        <span
                          className="px-2 py-0.5 rounded-[6px] text-[11px] font-semibold"
                          style={{ background: 'var(--success-bg)', color: 'var(--success)' }}
                        >
                          已掌握
                        </span>
                      )}
                      {fillProgress[currentSprintDrill.id] === 'wrong' && (
                        <span
                          className="px-2 py-0.5 rounded-[6px] text-[11px] font-semibold"
                          style={{ background: 'var(--error-bg)', color: 'var(--error)' }}
                        >
                          曾答错
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[var(--text-muted)] tabular-nums">
                      第 {Math.min(sprintIdx + 1, filteredFills.length)} / {filteredFills.length} 题
                    </span>
                  </div>

                  {/* Prompt */}
                  <div className="text-[16px] leading-relaxed font-medium text-[var(--text)] bg-[var(--bg-soft)] p-5 rounded-[10px] border border-[var(--divider)]">
                    <MathText text={currentSprintDrill.prompt} glossary={glossary} />
                  </div>

                  {/* Hint toggle */}
                  {currentSprintDrill.hint && (
                    <div>
                      {sprintShowHint ? (
                        <div
                          className="px-3.5 py-2 rounded-[8px] text-xs"
                          style={{ background: 'var(--attention-bg)', color: 'var(--attention)' }}
                        >
                          💡 记忆线索：{currentSprintDrill.hint}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSprintShowHint(true)}
                          className="text-xs text-[var(--text-muted)] hover:text-[var(--action)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                          <span>卡壳了？看一眼记忆提示</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Input & Check */}
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={sprintInput}
                      onChange={(e) => {
                        setSprintInput(e.target.value);
                        if (sprintResult !== 'idle') setSprintResult('idle');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (sprintResult === 'correct') goSprintStep(1);
                          else submitSprintCheck();
                        }
                      }}
                      placeholder="输入核心术语，按 Enter 判分（或直接点「揭晓答案」）"
                      className="flex-1 min-w-[220px] h-10 px-3.5 rounded-[8px] border border-[var(--line-mid)] bg-[var(--surface)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--action)]"
                    />
                    <button
                      type="button"
                      onClick={submitSprintCheck}
                      className="h-10 px-4 rounded-[8px] text-xs font-semibold cursor-pointer"
                      style={{ background: 'var(--action)', color: 'var(--on-action)' }}
                    >
                      核对答案
                    </button>
                    <button
                      type="button"
                      onClick={() => setSprintResult('revealed')}
                      className="h-10 px-3.5 rounded-[8px] border border-[var(--divider)] bg-[var(--bg-soft)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                    >
                      直接揭晓
                    </button>
                  </div>

                  {/* Answer Feedback Box */}
                  {sprintResult !== 'idle' && (
                    <div
                      className="rounded-[10px] border p-4 space-y-2 animate-rise"
                      style={
                        sprintResult === 'correct'
                          ? { background: 'var(--success-bg)', borderColor: 'var(--success)' }
                          : sprintResult === 'wrong'
                          ? { background: 'var(--error-bg)', borderColor: 'var(--error)' }
                          : { background: 'var(--action-subtle)', borderColor: 'var(--action)' }
                      }
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-bold flex items-center gap-1.5 text-[var(--text)]">
                          {sprintResult === 'correct' ? (
                            <CheckCircle2 className="w-4 h-4" style={{ color: 'var(--success)' }} />
                          ) : sprintResult === 'wrong' ? (
                            <XCircle className="w-4 h-4" style={{ color: 'var(--error)' }} />
                          ) : (
                            <Eye className="w-4 h-4" style={{ color: 'var(--action)' }} />
                          )}
                          <span>标准答案：{currentSprintDrill.answer}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateFillStatus(currentSprintDrill.id, 'mastered')}
                            className="px-2.5 py-1 rounded-[6px] text-xs font-semibold cursor-pointer"
                            style={{ background: 'var(--success)', color: '#fff' }}
                          >
                            会了 ✓
                          </button>
                          <button
                            type="button"
                            onClick={() => updateFillStatus(currentSprintDrill.id, 'wrong')}
                            className="px-2.5 py-1 rounded-[6px] text-xs font-semibold cursor-pointer"
                            style={{ background: 'var(--error)', color: '#fff' }}
                          >
                            记错重刷
                          </button>
                        </div>
                      </div>
                      {currentSprintDrill.aliases?.length > 0 && (
                        <div className="text-xs text-[var(--text-secondary)]">
                          等价写法 / 英文：{currentSprintDrill.aliases.join(' / ')}
                        </div>
                      )}
                      {currentSprintDrill.hint && (
                        <div className="text-xs text-[var(--text-secondary)]">
                          解析记忆点：{currentSprintDrill.hint}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Footer Actions */}
                  <div className="pt-3 border-t border-[var(--divider)] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => addFillToSrs(currentSprintDrill)}
                        className="h-8 px-2.5 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] hover:border-[var(--action)] hover:text-[var(--action)] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        <span>加入 SRS 卡片</span>
                      </button>
                      {onAskGpt && (
                        <button
                          type="button"
                          onClick={() =>
                            onAskGpt({
                              displayLabel: `讲透填空 #${currentSprintDrill.num}：${currentSprintDrill.answer}`,
                              prompt: `请用大白话+经典实验讲透发展心理学这道概念填空背后的知识点，并对比最容易混淆的相近概念：\n题干：${currentSprintDrill.prompt}\n答案：${currentSprintDrill.answer}`,
                            })
                          }
                          className="h-8 px-2.5 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--action)] hover:bg-[var(--action-subtle)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>问 AI 讲透</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => goSprintStep(-1)}
                        className="h-8 px-3 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-xs font-medium text-[var(--text)] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>上一题</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => goSprintStep(1)}
                        className="h-8 px-3.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        style={{ background: 'var(--action)', color: 'var(--on-action)' }}
                      >
                        <span>下一题</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                /* List Rapid-Drill Mode */
                <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] overflow-hidden">
                  <div className="px-4 py-2.5 bg-[var(--bg-soft)] border-b border-[var(--divider)] flex items-center justify-between gap-2 text-xs">
                    <span className="text-[var(--text-secondary)]">
                      共 {filteredFills.length} 题 · 点击任意蓝色遮罩即刻核对答案
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setListRevealedFills(new Set(filteredFills.map((f) => f.id)))}
                        className="text-[var(--action)] hover:underline cursor-pointer"
                      >
                        全部展开
                      </button>
                      <span className="text-[var(--divider)]">|</span>
                      <button
                        type="button"
                        onClick={() => setListRevealedFills(new Set())}
                        className="text-[var(--text-muted)] hover:underline cursor-pointer"
                      >
                        全部盖住
                      </button>
                    </div>
                  </div>
                  <div className="divide-y divide-[var(--divider)]/70">
                    {filteredFills.map((f) => {
                      const open = listRevealedFills.has(f.id);
                      const status = fillProgress[f.id];
                      return (
                        <div key={f.id} className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-[var(--bg-soft)]/50">
                          <div className="space-y-1.5 flex-1 min-w-0">
                            <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                              <span className="font-mono font-bold text-[var(--text-secondary)]">#{f.num}</span>
                              <span>{f.chapter}</span>
                            </div>
                            <div className="text-[13.5px] leading-relaxed text-[var(--text)]">{f.prompt}</div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setListRevealedFills((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(f.id)) next.delete(f.id);
                                    else next.add(f.id);
                                    return next;
                                  })
                                }
                                className="px-2.5 py-0.5 rounded-[6px] border text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                                style={
                                  open
                                    ? { background: 'var(--success-bg)', borderColor: 'var(--success)', color: 'var(--success)' }
                                    : { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)' }
                                }
                              >
                                {open ? <Check className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                <span>{open ? f.answer : '点击看答案'}</span>
                              </button>
                              {open && f.hint && <span className="text-xs text-[var(--text-muted)]">{f.hint}</span>}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateFillStatus(f.id, status === 'mastered' ? null : 'mastered')}
                              title="标记为已掌握"
                              className="p-1.5 rounded-[6px] border cursor-pointer"
                              style={
                                status === 'mastered'
                                  ? { background: 'var(--success-bg)', borderColor: 'var(--success)', color: 'var(--success)' }
                                  : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-muted)' }
                              }
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => updateFillStatus(f.id, status === 'wrong' ? null : 'wrong')}
                              title="加入错题队列"
                              className="p-1.5 rounded-[6px] border cursor-pointer"
                              style={
                                status === 'wrong'
                                  ? { background: 'var(--error-bg)', borderColor: 'var(--error)', color: 'var(--error)' }
                                  : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-muted)' }
                              }
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. 264 Definition Flashcards */}
          {devMode === 'defs' && (
            <div className="space-y-4">
              <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-[var(--text)]">
                      2022 查一畅名解宝典 + 名解补充（去重合并 {allDefs.length} 张翻牌卡）
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">
                      已背熟 {defKnownCount} / {allDefs.length} 张 · 点击卡片正面即可翻转看权威简练定义，一键导入 SRS 复习队列
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['all', 'unknown', 'known'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setDefFilter(f)}
                        className="h-7 px-2.5 rounded-[7px] border text-xs font-medium cursor-pointer"
                        style={
                          defFilter === f
                            ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)', fontWeight: 600 }
                            : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                        }
                      >
                        {f === 'all' ? '全部' : f === 'unknown' ? '未背熟' : `已背熟 (${defKnownCount})`}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setDefShuffleSeed((s) => (s === 0 ? Date.now() : 0))}
                      className="h-7 px-2.5 rounded-[7px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
                      style={defShuffleSeed > 0 ? { borderColor: 'var(--action)', color: 'var(--action)' } : undefined}
                    >
                      <Shuffle className="w-3 h-3" />
                      <span>{defShuffleSeed > 0 ? '已洗牌' : '随机洗牌'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDefRevealAll((v) => !v);
                        setDefFlippedIds(new Set());
                      }}
                      className="h-7 px-2.5 rounded-[7px] border border-[var(--divider)] bg-[var(--bg-soft)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      {defRevealAll ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      <span>{defRevealAll ? '全部盖住自测' : '全部翻开速览'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowChaPdf((v) => !v)}
                      className="h-7 px-2.5 rounded-[7px] border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      style={
                        showChaPdf
                          ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)' }
                          : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                      }
                    >
                      <FileText className="w-3 h-3" />
                      <span>{showChaPdf ? '收起查一畅原版 PDF' : '查看查一畅 13 页原版 PDF'}</span>
                    </button>
                  </div>
                </div>

                {showChaPdf && (
                  <div className="pt-2 border-t border-[var(--divider)]">
                    <SeniorPdfPane docId="dev-defs-cha" page={chaPdfPage} onPageChange={setChaPdfPage} />
                  </div>
                )}

                {/* Chapter filter pills */}
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--divider)]">
                  <button
                    type="button"
                    onClick={() => setDefChapter('全部章节')}
                    className="px-2.5 py-1 rounded-[7px] border text-xs font-medium cursor-pointer"
                    style={
                      defChapter === '全部章节'
                        ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)', fontWeight: 600 }
                        : { background: 'var(--bg-soft)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                    }
                  >
                    全部 ({allDefs.length})
                  </button>
                  {defChapters.map(([ch, cnt]) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setDefChapter(ch)}
                      className="px-2.5 py-1 rounded-[7px] border text-xs font-medium cursor-pointer"
                      style={
                        defChapter === ch
                          ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)', fontWeight: 600 }
                          : { background: 'var(--bg-soft)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                      }
                    >
                      {ch} ({cnt})
                    </button>
                  ))}
                </div>
              </div>

              {/* Cards Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {pagedDefs.map((card) => {
                  const flipped = defRevealAll || defFlippedIds.has(card.id);
                  const known = Boolean(defKnown[card.id]);
                  return (
                    <div
                      key={card.id}
                      className="rounded-[10px] border bg-[var(--surface)] p-4 flex flex-col justify-between gap-3 transition-colors"
                      style={{ borderColor: known ? 'var(--success)' : 'var(--divider)' }}
                    >
                      <div
                        className="space-y-2 cursor-pointer"
                        onClick={() =>
                          setDefFlippedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(card.id)) next.delete(card.id);
                            else next.add(card.id);
                            return next;
                          })
                        }
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                          <span className="truncate">{card.chapter}</span>
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-soft)] shrink-0">{card.source}</span>
                        </div>
                        <div className="text-[15px] font-bold text-[var(--text)]">{card.term}</div>
                        {flipped ? (
                          <div className="text-[13px] leading-relaxed text-[var(--text-secondary)] pt-1.5 border-t border-[var(--divider)]/70 animate-rise">
                            <MathText text={card.definition} glossary={glossary} />
                          </div>
                        ) : (
                          <div className="pt-2">
                            <span
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-dashed text-xs font-medium"
                              style={{
                                borderColor: 'var(--action)',
                                background: 'var(--action-subtle)',
                                color: 'var(--action)',
                              }}
                            >
                              <Eye className="w-3 h-3" />
                              <span>先在脑中背一遍，点击翻牌核对</span>
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-[var(--divider)]/70 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleDefKnown(card.id)}
                          className="px-2.5 py-1 rounded-[6px] border text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={
                            known
                              ? { background: 'var(--success-bg)', borderColor: 'var(--success)', color: 'var(--success)' }
                              : { background: 'var(--bg-soft)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                          }
                        >
                          <Check className="w-3 h-3" />
                          <span>{known ? '已背熟' : '标为已会'}</span>
                        </button>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={defAddingId === card.id}
                            onClick={() => addDefToSrs(card)}
                            title="加入今日 SRS 间隔重复记忆队列"
                            className="px-2 py-1 rounded-[6px] border border-[var(--divider)] text-[11px] text-[var(--text-muted)] hover:text-[var(--action)] hover:border-[var(--action)] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <PlusCircle className="w-3 h-3" />
                            <span>+SRS</span>
                          </button>
                          {onAskGpt && (
                            <button
                              type="button"
                              onClick={() =>
                                onAskGpt({
                                  displayLabel: `名解记忆法：${card.term}`,
                                  prompt: `请用 1 个生活实例 + 考场一句话采分模板，帮我秒记发展心理学名词「${card.term}」（原定义：${card.definition}）。`,
                                })
                              }
                              className="px-2 py-1 rounded-[6px] text-[11px] font-medium text-[var(--action)] hover:bg-[var(--action-subtle)] cursor-pointer"
                            >
                              问 AI
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pagination */}
              {defTotalPages > 1 && (
                <div className="flex items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={defPage <= 1}
                    onClick={() => setDefPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-3 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--text)] disabled:opacity-40 cursor-pointer"
                  >
                    上一页
                  </button>
                  <span className="text-xs font-mono text-[var(--text-muted)] tabular-nums">
                    第 {defPage} / {defTotalPages} 页（共 {filteredDefs.length} 张）
                  </span>
                  <button
                    type="button"
                    disabled={defPage >= defTotalPages}
                    onClick={() => setDefPage((p) => Math.min(defTotalPages, p + 1))}
                    className="h-8 px-3 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--text)] disabled:opacity-40 cursor-pointer"
                  >
                    下一页
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 3. Lifespan 5-Stage Visual Timeline */}
          {devMode === 'timeline' && (
            <div className="space-y-4">
              <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-[15px] font-bold text-[var(--text)]">
                    毕生发展 5 阶段一图纵览（皮亚杰 × 埃里克森 × 语言 × 社会性 × 考场得分眼）
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    把发展心理学最零散的年龄节点、阶段冲突与实验范式压缩成一条纵向主线，选择题看到年龄即可秒定位。
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTimelineMaskExam((v) => !v);
                      setTimelineRevealedStages(new Set());
                    }}
                    className="h-8 px-3 rounded-[8px] border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    style={
                      timelineMaskExam
                        ? { background: 'var(--attention-bg)', borderColor: 'var(--attention)', color: 'var(--attention)' }
                        : { background: 'var(--bg-soft)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                    }
                  >
                    {timelineMaskExam ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{timelineMaskExam ? '显示考场得分眼' : '遮罩得分眼自测'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimelineShowMermaid((v) => !v)}
                    className="h-8 px-3 rounded-[8px] border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    style={
                      timelineShowMermaid
                        ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)' }
                        : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                    }
                  >
                    <Network className="w-3.5 h-3.5" />
                    <span>{timelineShowMermaid ? '隐藏矢量时间轴' : '展开可导出 PNG 矢量图'}</span>
                  </button>
                </div>
              </div>

              {timelineShowMermaid && devTimelineMermaid && (
                <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-4">
                  <RichAiMessage text={`\`\`\`mermaid\n${devTimelineMermaid}\n\`\`\``} glossary={glossary} />
                </div>
              )}

              {/* Visual Progression Strip */}
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                {data.dev_timeline.map((st, idx) => {
                  const stageColors = [
                    'var(--dio-sky)',
                    'var(--dio-mint)',
                    'var(--dio-amber)',
                    'var(--dio-coral)',
                    'var(--action)',
                  ];
                  const accent = stageColors[idx % stageColors.length];
                  const examHidden = timelineMaskExam && !timelineRevealedStages.has(idx);
                  return (
                    <div
                      key={st.stage}
                      className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] overflow-hidden flex flex-col"
                    >
                      <div className="px-3.5 py-2.5 border-b border-[var(--divider)] flex items-center justify-between" style={{ borderTop: `3px solid ${accent}` }}>
                        <div>
                          <div className="text-[14px] font-bold text-[var(--text)]">{st.stage}</div>
                          <div className="text-[11px] font-mono text-[var(--text-muted)]">{st.age}</div>
                        </div>
                        {idx < data.dev_timeline.length - 1 && (
                          <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] hidden md:block" />
                        )}
                      </div>
                      <div className="p-3.5 space-y-2.5 text-xs flex-1">
                        <div>
                          <div className="text-[10.5px] font-bold uppercase text-[var(--text-muted)]">皮亚杰认知</div>
                          <div className="text-[var(--text)] leading-relaxed mt-0.5">{st.piaget}</div>
                        </div>
                        <div>
                          <div className="text-[10.5px] font-bold uppercase text-[var(--text-muted)]">埃里克森冲突</div>
                          <div className="text-[var(--text)] leading-relaxed mt-0.5">{st.erikson}</div>
                        </div>
                        <div>
                          <div className="text-[10.5px] font-bold uppercase text-[var(--text-muted)]">语言里程碑</div>
                          <div className="text-[var(--text-secondary)] leading-relaxed mt-0.5">{st.language}</div>
                        </div>
                        <div>
                          <div className="text-[10.5px] font-bold uppercase text-[var(--text-muted)]">社会性与依恋</div>
                          <div className="text-[var(--text-secondary)] leading-relaxed mt-0.5">{st.social}</div>
                        </div>
                      </div>
                      <div className="px-3.5 py-2.5 border-t border-[var(--divider)] bg-[var(--bg-soft)] text-xs">
                        <div className="text-[10.5px] font-bold mb-1" style={{ color: 'var(--attention)' }}>
                          🎯 考场高频得分眼
                        </div>
                        {examHidden ? (
                          <button
                            type="button"
                            onClick={() =>
                              setTimelineRevealedStages((prev) => {
                                const next = new Set(prev);
                                next.add(idx);
                                return next;
                              })
                            }
                            className="w-full py-1.5 rounded-[6px] border border-dashed text-[11.5px] font-medium cursor-pointer"
                            style={{ borderColor: 'var(--action)', background: 'var(--action-subtle)', color: 'var(--action)' }}
                          >
                            点击揭晓本阶段必考坑
                          </button>
                        ) : (
                          <div className="text-[var(--text)] leading-relaxed">{st.exam_key}</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. Jin Nan / Zhou Bian Course Outline */}
          {devMode === 'guide' && devGuide && (
            <SeniorGuideReader
              guide={devGuide}
              searchQuery={searchQuery}
              glossary={glossary}
              onAskGpt={onAskGpt}
              onRefresh={onRefresh}
            />
          )}
        </div>
      )}

      {/* ==================== PSYCHOMETRICS WORKSPACE ==================== */}
      {course === '心理测量' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'formulas', label: `高频手算公式 & 论述骨架 (${data.formula_cards.length})`, icon: <Sigma className="w-3.5 h-3.5" /> },
                { key: 'matrix', label: '经典量表 & 测验对比矩阵', icon: <Table2 className="w-3.5 h-3.5" /> },
                { key: 'guides', label: '13 页考前速通 & 猹猹 2022-RV', icon: <FileText className="w-3.5 h-3.5" /> },
              ] as { key: PsyMode; label: string; icon: React.ReactNode }[]
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setPsyMode(item.key)}
                className="h-9 px-3.5 rounded-[8px] border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                style={
                  psyMode === item.key
                    ? { background: 'var(--action)', borderColor: 'var(--action)', color: 'var(--on-action)' }
                    : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                }
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          {/* 1. Formula 3-Step Cards */}
          {psyMode === 'formulas' && (
            <div className="space-y-4">
              <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-[15px] font-bold text-[var(--text)]">
                    心理测量 8 大考场必杀公式 & 30 分压轴量表设计模板
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    <MathText text="直击课堂听懂但考场手算易错的公式（含四选多猜测校正 $K=15$、SEM 置信区间、$r_{xy}^2 \le r_{xx}$ 纠偏）。" />
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFormulaBlindMode((v) => !v);
                    setRevealedFormulas(new Set());
                  }}
                  className="h-8 px-3 rounded-[8px] border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  style={
                    formulaBlindMode
                      ? { background: 'var(--attention-bg)', borderColor: 'var(--attention)', color: 'var(--attention)' }
                      : { background: 'var(--bg-soft)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                  }
                >
                  {formulaBlindMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  <span>{formulaBlindMode ? '退出默写模式' : '开启公式默写遮罩'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {filteredFormulas.map((f: SeniorFormulaCard) => {
                  const hidden = formulaBlindMode && !revealedFormulas.has(f.id);
                  return (
                    <article
                      key={f.id}
                      className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] p-5 flex flex-col justify-between gap-3.5"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span
                              className="px-2 py-0.5 rounded-[6px] text-[11px] font-semibold"
                              style={{ background: 'var(--dio-sky-tint)', color: 'var(--dio-sky-deep)' }}
                            >
                              {f.category}
                            </span>
                            <h4 className="text-[15px] font-bold text-[var(--text)] mt-1.5">{f.title}</h4>
                          </div>
                          {onAskGpt && (
                            <button
                              type="button"
                              onClick={() =>
                                onAskGpt({
                                  displayLabel: `出同类计算题：${f.title}`,
                                  prompt: `请围绕心理测量考点「${f.title}」（公式：$${f.formula}$），为我现场出 1 道贴近浙大期末难度的手算题（先给题干，再附分步标准解题过程和易错提醒）。`,
                                })
                              }
                              className="px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold text-[var(--action)] hover:bg-[var(--action-subtle)] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>出同类手算题</span>
                            </button>
                          )}
                        </div>

                        {/* Formula Box */}
                        <div className="rounded-[8px] border border-[var(--divider)] bg-[var(--bg-soft)] px-4 py-3 text-center overflow-x-auto">
                          {hidden ? (
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedFormulas((prev) => {
                                  const next = new Set(prev);
                                  next.add(f.id);
                                  return next;
                                })
                              }
                              className="py-2 px-4 rounded-[8px] border border-dashed text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              style={{ borderColor: 'var(--action)', background: 'var(--action-subtle)', color: 'var(--action)' }}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>在草稿纸默写完，点击核对公式</span>
                            </button>
                          ) : (
                            <MathText text={`$$${f.formula}$$`} />
                          )}
                        </div>

                        {/* Numbered Steps */}
                        <ol className="space-y-1.5">
                          {f.steps.map((st, idx) => (
                            <li key={idx} className="flex items-start gap-2 text-[13px] text-[var(--text-secondary)] leading-relaxed">
                              <span
                                className="w-5 h-5 rounded-full text-[11px] font-mono font-bold flex items-center justify-center shrink-0 mt-0.5"
                                style={{ background: 'var(--action-subtle)', color: 'var(--action)' }}
                              >
                                {idx + 1}
                              </span>
                              <span>
                                <MathText text={st} glossary={glossary} />
                              </span>
                            </li>
                          ))}
                        </ol>
                      </div>

                      {/* Trap callout */}
                      <div
                        className="rounded-[8px] px-3.5 py-2.5 text-xs leading-relaxed"
                        style={{ background: 'var(--attention-bg)', color: 'var(--attention)' }}
                      >
                        <strong>⚠️ 考场防坑：</strong>
                        {f.trap}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* 2. Scale & Test Comparison Matrix */}
          {psyMode === 'matrix' && (
            <div className="space-y-4">
              {/* Term-Specific Scope Notice */}
              <div
                className="rounded-[10px] border px-4 py-3 text-xs leading-relaxed flex items-start gap-2.5"
                style={{ background: 'var(--dio-sky-tint)', borderColor: 'var(--dio-sky)', color: 'var(--dio-sky-deep)' }}
              >
                <Compass className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong>本学期考纲减负提醒（核自第 15 讲录音原话）：</strong>
                  「测验等值」与「目标参照测验」本学期期末明确不考；而下方「五大经典态度量表」「智力与人格主流测验」以及「常模导出分数」都是客观题 + 30 分压轴论述题的核心弹药库！
                </div>
              </div>

              {/* Attitude Scales Matrix */}
              <section className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] overflow-hidden">
                <div className="px-4 py-3 bg-[var(--bg-soft)] border-b border-[var(--divider)] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[14.5px] font-bold text-[var(--text)]">
                      矩阵一：五大经典态度量表一页对比（单选 / 简答高频）
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMatrixMaskFeature((v) => !v);
                      setRevealedMatrixRows(new Set());
                    }}
                    className="h-7 px-2.5 rounded-[7px] border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    style={
                      matrixMaskFeature
                        ? { background: 'var(--attention-bg)', borderColor: 'var(--attention)', color: 'var(--attention)' }
                        : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                    }
                  >
                    {matrixMaskFeature ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{matrixMaskFeature ? '显示识别特征' : '遮罩特征自测'}</span>
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--divider)] bg-[var(--bg-soft)]/50 text-[var(--text-muted)]">
                        <th className="py-2.5 px-4 font-semibold">量表名称</th>
                        <th className="py-2.5 px-4 font-semibold">测量水平</th>
                        <th className="py-2.5 px-4 font-semibold">核心编制方法</th>
                        <th className="py-2.5 px-4 font-semibold">考场一秒识别特征</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--divider)]/70">
                      {data.scale_matrix.classic_attitude_scales.map((row, idx) => {
                        const rKey = `att-${idx}`;
                        const masked = matrixMaskFeature && !revealedMatrixRows.has(rKey);
                        return (
                          <tr key={row.name} className="hover:bg-[var(--bg-soft)]/50">
                            <td className="py-3 px-4 font-bold text-[var(--text)] whitespace-nowrap">{row.name}</td>
                            <td className="py-3 px-4">
                              <span
                                className="px-2 py-0.5 rounded-[6px] font-semibold"
                                style={{ background: 'var(--action-subtle)', color: 'var(--action)' }}
                              >
                                {row.level}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-[var(--text-secondary)]">{row.method}</td>
                            <td className="py-3 px-4 text-[var(--text)] leading-relaxed">
                              {masked ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRevealedMatrixRows((prev) => new Set(prev).add(rKey))
                                  }
                                  className="px-2.5 py-0.5 rounded-[6px] border border-dashed text-xs font-medium cursor-pointer"
                                  style={{ borderColor: 'var(--action)', background: 'var(--action-subtle)', color: 'var(--action)' }}
                                >
                                  点击核对识别特征
                                </button>
                              ) : (
                                row.key_feature
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Major Tests Matrix */}
              <section className="rounded-[10px] border border-[var(--divider)] bg-[var(--surface)] overflow-hidden">
                <div className="px-4 py-3 bg-[var(--bg-soft)] border-b border-[var(--divider)]">
                  <h3 className="text-[14.5px] font-bold text-[var(--text)]">
                    矩阵二：六大经典智力 & 人格测验家族速查表
                  </h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 p-4">
                  {data.scale_matrix.major_tests.map((t, idx) => {
                    const rKey = `test-${idx}`;
                    const masked = matrixMaskFeature && !revealedMatrixRows.has(rKey);
                    return (
                      <div
                        key={t.name}
                        className="rounded-[8px] border border-[var(--divider)] bg-[var(--bg-soft)]/40 p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[14px] font-bold text-[var(--text)]">{t.name}</span>
                          <span
                            className="px-2 py-0.5 rounded-[6px] text-[10.5px] font-semibold"
                            style={{ background: 'var(--dio-sky-tint)', color: 'var(--dio-sky-deep)' }}
                          >
                            {t.domain}
                          </span>
                        </div>
                        <div className="text-xs text-[var(--text-secondary)] leading-relaxed">{t.core}</div>
                        <div className="pt-2 border-t border-[var(--divider)] text-xs">
                          <span className="font-semibold" style={{ color: 'var(--attention)' }}>
                            考点：
                          </span>
                          {masked ? (
                            <button
                              type="button"
                              onClick={() => setRevealedMatrixRows((prev) => new Set(prev).add(rKey))}
                              className="ml-1 px-2 py-0.5 rounded border border-dashed text-[11px] font-medium cursor-pointer"
                              style={{ borderColor: 'var(--action)', background: 'var(--action-subtle)', color: 'var(--action)' }}
                            >
                              点击揭晓
                            </button>
                          ) : (
                            <span className="text-[var(--text)]">{t.exam_tip}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* 3. Psychometrics 13-Page Speed Note & 2022-RV Reader */}
          {psyMode === 'guides' && activePsyGuide && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {psyGuides.map((g) => {
                  const active = g.id === activePsyGuide.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSelectedPsyGuideId(g.id)}
                      className="px-3.5 py-2 rounded-[8px] border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                      style={
                        active
                          ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)' }
                          : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                      }
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{g.title}</span>
                      <span className="font-mono text-[11px] opacity-75">
                        ({g.chapter_count}章 · {g.point_count}条)
                      </span>
                    </button>
                  );
                })}
              </div>
              <SeniorGuideReader
                guide={activePsyGuide}
                searchQuery={searchQuery}
                glossary={glossary}
                onAskGpt={onAskGpt}
                onRefresh={onRefresh}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
