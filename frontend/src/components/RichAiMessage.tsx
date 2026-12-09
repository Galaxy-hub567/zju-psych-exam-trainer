import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Image as ImageIcon,
  Lightbulb,
  Maximize2,
  Network,
  Target,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { GlossaryTerm } from '../types';
import { MathText } from './MathText';

interface RichAiMessageProps {
  text: string;
  glossary?: GlossaryTerm[];
  onFixMermaid?: (brokenCode: string) => void;
}

type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'mermaid'; code: string }
  | { type: 'svg'; code: string }
  | { type: 'code'; lang: string; code: string }
  | { type: 'math_block'; expr: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'list'; ordered: boolean; items: { indent: number; text: string }[] }
  | { type: 'hr' }
  | { type: 'paragraph'; text: string };

function sanitizeMermaid(raw: string): string {
  let code = raw.trim();
  // Remove HTML tags (we render pure SVG text with htmlLabels: false for crisp 2x PNG export)
  code = code.replace(/<br\s*\/?>/gi, ' · ').replace(/<\/?(?:b|strong|i|em|span|div|small)[^>]*>/gi, '');
  // Auto-quote unquoted square-bracket node labels that contain parentheses, colons, slashes, or punctuation
  code = code.replace(
    /(\b[A-Za-z][A-Za-z0-9_-]*)\[([^\]"\n]+)\]/g,
    (_m, id: string, label: string) => {
      const cleaned = label.replace(/"/g, "'").trim();
      return `${id}["${cleaned}"]`;
    }
  );
  // Auto-quote unquoted rounded-node labels A(foo: bar)
  code = code.replace(
    /(\b[A-Za-z][A-Za-z0-9_-]*)\(([^)"\n]+)\)/g,
    (_m, id: string, label: string) => {
      if (label.startsWith('(') || label.startsWith('[')) return _m;
      const cleaned = label.replace(/"/g, "'").trim();
      return `${id}("${cleaned}")`;
    }
  );
  // Quote subgraph titles that contain spaces or Chinese parentheses if unquoted
  code = code.replace(/^(\s*subgraph\s+)([A-Za-z0-9_-]+)\s+\[([^\]]+)\]\s*$/gm, (_m, pre, id, title) => {
    const cleaned = title.replace(/"/g, "'").trim();
    return `${pre}${id}["${cleaned}"]`;
  });
  return code;
}

function downloadSvgAsPng(svgMarkup: string, filename = 'UniSprint-知识框架图.png', dark = false) {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgMarkup, 'image/svg+xml');
    const svgEl = doc.querySelector('svg');
    if (!svgEl) return;

    let w = 1100;
    let h = 760;
    const vb = svgEl.getAttribute('viewBox');
    if (vb) {
      const parts = vb.trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
        w = Math.ceil(parts[2]);
        h = Math.ceil(parts[3]);
      }
    }
    svgEl.setAttribute('width', String(w));
    svgEl.setAttribute('height', String(h));
    if (!svgEl.getAttribute('xmlns')) {
      svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }

    const serialized = new XMLSerializer().serializeToString(svgEl);
    const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const pad = 28;
      const canvas = document.createElement('canvas');
      canvas.width = (w + pad * 2) * scale;
      canvas.height = (h + pad * 2) * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.scale(scale, scale);
        ctx.fillStyle = dark ? '#181816' : '#FBFAF8';
        ctx.fillRect(0, 0, w + pad * 2, h + pad * 2);
        ctx.drawImage(img, pad, pad, w, h);
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = filename;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  } catch {
    // ignore export errors
  }
}

const MermaidDiagramCard: React.FC<{ code: string; onFixMermaid?: (broken: string) => void }> = ({
  code,
  onFixMermaid,
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [svg, setSvg] = useState<string>('');
  const [err, setErr] = useState<string>('');
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [lightbox, setLightbox] = useState(false);
  const [zoom, setZoom] = useState(1);
  const mountedRef = useRef(true);

  const isDark =
    typeof document !== 'undefined' && document.documentElement.classList.contains('dim');

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    const renderDiagram = async () => {
      try {
        const mermaidMod = await import('mermaid');
        const mermaid = mermaidMod.default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: 'base',
          fontFamily: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif',
          flowchart: {
            htmlLabels: false,
            useMaxWidth: true,
            curve: 'basis',
            nodeSpacing: 34,
            rankSpacing: 46,
            padding: 14,
          },
          themeVariables: isDark
            ? {
                background: '#181816',
                primaryColor: '#1E332D',
                primaryTextColor: '#F3F1EC',
                primaryBorderColor: '#4BA893',
                secondaryColor: '#2E261B',
                secondaryTextColor: '#F3F1EC',
                secondaryBorderColor: '#D49A4A',
                tertiaryColor: '#232833',
                tertiaryTextColor: '#F3F1EC',
                tertiaryBorderColor: '#6EA0E8',
                lineColor: '#8B968F',
                clusterBkg: '#202220',
                clusterBorder: '#3B423E',
                edgeLabelBackground: '#181816',
                fontSize: '13px',
              }
            : {
                background: '#FFFFFF',
                primaryColor: '#EAF5F1',
                primaryTextColor: '#1C1B18',
                primaryBorderColor: '#2C7A68',
                secondaryColor: '#FDF4E7',
                secondaryTextColor: '#1C1B18',
                secondaryBorderColor: '#C47A2C',
                tertiaryColor: '#EEF3FC',
                tertiaryTextColor: '#1C1B18',
                tertiaryBorderColor: '#3B73C7',
                lineColor: '#6D7A74',
                clusterBkg: '#F7F5F0',
                clusterBorder: '#D4CFC4',
                edgeLabelBackground: '#FFFFFF',
                fontSize: '13px',
              },
        });

        const cleaned = sanitizeMermaid(code);
        const renderId = `mmd_${uid}_${Date.now().toString(36)}`;
        const result = await mermaid.render(renderId, cleaned);
        if (!cancelled && mountedRef.current) {
          setSvg(result.svg);
          setErr('');
        }
      } catch (e: any) {
        if (!cancelled && mountedRef.current) {
          setErr(String(e?.message || e || '图表语法解析异常'));
          setSvg('');
        }
      }
    };
    renderDiagram();
    return () => {
      cancelled = true;
      mountedRef.current = false;
    };
  }, [code, uid, isDark]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox]);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="my-3 rounded-2xl border border-[var(--line-mid)] bg-[var(--surface)] overflow-hidden shadow-[var(--shadow-1)]">
      {/* Diagram Header Toolbar */}
      <div className="px-3 py-2 bg-[var(--bg-alt)] border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--dio-mint-deep)' }}>
          <Network className="w-3.5 h-3.5" />
          <span>矢量知识框架图（SVG）</span>
        </div>
        <div className="flex items-center gap-1">
          {svg && (
            <>
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setLightbox(true);
                }}
                className="px-2 py-1 rounded-lg hover:bg-[var(--surface)] text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer border border-transparent hover:border-[var(--line-mid)]"
                title="全屏放大查看"
              >
                <Maximize2 className="w-3 h-3" /> 放大看图
              </button>
              <button
                type="button"
                onClick={() => downloadSvgAsPng(svg, 'UniSprint-知识框架图.png', isDark)}
                className="px-2 py-1 rounded-lg hover:bg-[var(--surface)] text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer border border-transparent hover:border-[var(--line-mid)]"
                title="导出 2x 高清 PNG 图片"
              >
                <Download className="w-3 h-3" /> 存高清图
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowCode((s) => !s)}
            className="px-2 py-1 rounded-lg hover:bg-[var(--surface)] text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
          >
            <Code2 className="w-3 h-3" /> {showCode ? '隐藏源码' : '源码'}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="px-2 py-1 rounded-lg hover:bg-[var(--surface)] text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            {copied ? '已复制' : '复制'}
          </button>
        </div>
      </div>

      {/* Rendered SVG Canvas */}
      {svg ? (
        <div
          className="p-4 overflow-x-auto flex justify-center cursor-zoom-in bg-[var(--surface)]"
          onClick={() => {
            setZoom(1);
            setLightbox(true);
          }}
          title="点击全屏放大查看"
        >
          <div
            className="mermaid-svg-host w-full flex justify-center [&>svg]:max-w-full [&>svg]:h-auto"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </div>
      ) : err ? (
        <div className="p-3.5 text-xs space-y-2">
          <div className="text-[var(--dio-amber-deep)] font-medium">
            图表语法略有瑕疵，已自动展示源码（不影响阅读）：{err.slice(0, 120)}
          </div>
          <pre className="p-2.5 rounded-xl bg-[var(--bg-soft)] overflow-x-auto text-[11px] font-mono leading-relaxed text-[var(--text-secondary)]">
            {code}
          </pre>
          {onFixMermaid && (
            <button
              type="button"
              onClick={() => onFixMermaid(code)}
              className="px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
              style={{ background: 'var(--dio-mint-tint)', color: 'var(--dio-mint-deep)' }}
            >
              让 GPT-5 自动修复图表语法
            </button>
          )}
        </div>
      ) : (
        <div className="p-6 text-center text-xs text-[var(--text-muted)] animate-pulse">
          正在渲染高清矢量知识图…
        </div>
      )}

      {showCode && (
        <pre className="px-3.5 py-2.5 border-t border-[var(--line)] bg-[var(--bg-soft)] overflow-x-auto text-[11px] font-mono leading-relaxed text-[var(--text-secondary)]">
          {code}
        </pre>
      )}

      {/* Fullscreen Zoomable Lightbox */}
      {lightbox && svg && (
        <div
          className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-sm flex flex-col p-4 sm:p-6"
          onClick={() => setLightbox(false)}
        >
          <div
            className="max-w-6xl w-full h-full mx-auto rounded-3xl border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow-3)] flex flex-col overflow-hidden animate-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3 border-b border-[var(--line)] bg-[var(--bg-alt)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--text)]">
                <Network className="w-4 h-4" style={{ color: 'var(--dio-mint-deep)' }} />
                <span>知识框架图 · 全屏高清视图</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(2))))}
                  className="p-1.5 rounded-lg border border-[var(--line-mid)] hover:bg-[var(--surface)] cursor-pointer"
                  title="缩小"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="px-2 py-1 rounded-lg border border-[var(--line-mid)] hover:bg-[var(--surface)] font-mono cursor-pointer"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.2).toFixed(2))))}
                  className="p-1.5 rounded-lg border border-[var(--line-mid)] hover:bg-[var(--surface)] cursor-pointer"
                  title="放大"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => downloadSvgAsPng(svg, 'UniSprint-知识框架图.png', isDark)}
                  className="px-3 py-1.5 rounded-full font-semibold inline-flex items-center gap-1 cursor-pointer ml-1"
                  style={{ background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }}
                >
                  <Download className="w-3.5 h-3.5" /> 保存高清 PNG
                </button>
                <button
                  type="button"
                  onClick={() => setLightbox(false)}
                  className="p-1.5 rounded-full hover:bg-[var(--surface)] text-[var(--text-secondary)] cursor-pointer ml-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-6 flex items-start justify-center bg-[var(--surface)]">
              <div
                style={{
                  transform: `scale(${zoom})`,
                  transformOrigin: 'top center',
                  transition: 'transform 140ms ease',
                }}
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function sanitizeRawSvg(raw: string, scopeId: string): { html: string; label: string } | null {
  try {
    const trimmed = raw.trim();
    const match = trimmed.match(/<svg[\s\S]*<\/svg>/i);
    if (!match) return null;
    const parser = new DOMParser();
    let doc = parser.parseFromString(match[0], 'image/svg+xml');
    let svgEl = doc.querySelector('svg');
    if (!svgEl || doc.querySelector('parsererror')) {
      const htmlDoc = parser.parseFromString(match[0], 'text/html');
      svgEl = htmlDoc.querySelector('svg');
    }
    if (!svgEl) return null;

    const blockedTags = new Set([
      'script',
      'foreignobject',
      'iframe',
      'object',
      'embed',
      'link',
      'meta',
      'base',
      'audio',
      'video',
      'applet',
    ]);
    const toRemove: Element[] = [];
    const allEls = [svgEl, ...Array.from(svgEl.querySelectorAll('*'))];
    for (const el of allEls) {
      const tag = el.tagName.toLowerCase();
      if (blockedTags.has(tag)) {
        toRemove.push(el);
        continue;
      }
      if (tag === 'style' && el.textContent) {
        el.textContent = el.textContent.replace(/@import|expression\s*\(|javascript:|url\s*\(\s*['"]?https?:/gi, '');
      }
      for (const attr of Array.from(el.attributes)) {
        const an = attr.name.toLowerCase();
        const av = attr.value.trim();
        if (an.startsWith('on')) {
          el.removeAttribute(attr.name);
        } else if (
          (an === 'href' || an === 'xlink:href' || an === 'src') &&
          !/^#[A-Za-z0-9_-]+$/.test(av)
        ) {
          el.removeAttribute(attr.name);
        } else if (/javascript:|data:text\/html/i.test(av)) {
          el.removeAttribute(attr.name);
        }
      }
    }
    for (const el of toRemove) el.remove();

    // Scope internal IDs so multiple SVGs in the same chat never collide on gradient/clipPath IDs
    const idMap = new Map<string, string>();
    for (const el of Array.from(svgEl.querySelectorAll('[id]'))) {
      const oldId = el.getAttribute('id');
      if (oldId && !idMap.has(oldId)) {
        const nextId = `svg_${scopeId}_${oldId}`;
        idMap.set(oldId, nextId);
        el.setAttribute('id', nextId);
      }
    }
    if (idMap.size > 0) {
      for (const el of [svgEl, ...Array.from(svgEl.querySelectorAll('*'))]) {
        for (const attr of Array.from(el.attributes)) {
          let val = attr.value;
          let changed = false;
          if (val.includes('url(#')) {
            val = val.replace(/url\(#([^)]+)\)/g, (m, id) => {
              const mapped = idMap.get(id);
              if (mapped) {
                changed = true;
                return `url(#${mapped})`;
              }
              return m;
            });
          }
          if ((attr.name === 'href' || attr.name === 'xlink:href') && val.startsWith('#')) {
            const mapped = idMap.get(val.slice(1));
            if (mapped) {
              val = `#${mapped}`;
              changed = true;
            }
          }
          if (changed) el.setAttribute(attr.name, val);
        }
      }
    }

    if (!svgEl.getAttribute('xmlns')) {
      svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    if (!svgEl.getAttribute('viewBox')) {
      const wNum = parseFloat(svgEl.getAttribute('width') || '');
      const hNum = parseFloat(svgEl.getAttribute('height') || '');
      if (Number.isFinite(wNum) && Number.isFinite(hNum) && wNum > 0 && hNum > 0) {
        svgEl.setAttribute('viewBox', `0 0 ${wNum} ${hNum}`);
      }
    }
    const label = (svgEl.getAttribute('aria-label') || svgEl.querySelector('title')?.textContent || '').trim();
    const serialized = new XMLSerializer().serializeToString(svgEl);
    return { html: serialized, label };
  } catch {
    return null;
  }
}

const SvgIllustrationCard: React.FC<{ code: string }> = ({ code }) => {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [lightbox, setLightbox] = useState(false);
  const [zoom, setZoom] = useState(1);

  const isDark =
    typeof document !== 'undefined' && document.documentElement.classList.contains('dim');

  const safeSvg = useMemo(() => sanitizeRawSvg(code, uid), [code, uid]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox]);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownloadSvg = () => {
    if (!safeSvg) return;
    const blob = new Blob([safeSvg.html], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeSvg.label || 'UniSprint-矢量图示'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!safeSvg) {
    return <CodeBlockCard lang="svg" code={code} />;
  }

  return (
    <div className="my-3 rounded-2xl border border-[var(--line-mid)] bg-[var(--surface)] overflow-hidden shadow-[var(--shadow-1)]">
      <div className="px-3 py-2 bg-[var(--bg-alt)] border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--action)' }}>
          <ImageIcon className="w-3.5 h-3.5" />
          <span>SVG 矢量图示{safeSvg.label ? ` · ${safeSvg.label}` : ''}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setLightbox(true);
            }}
            className="px-2 py-1 rounded-lg hover:bg-[var(--surface)] text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer border border-transparent hover:border-[var(--line-mid)]"
            title="全屏放大查看"
          >
            <Maximize2 className="w-3 h-3" /> 放大
          </button>
          <button
            type="button"
            onClick={() => downloadSvgAsPng(safeSvg.html, `${safeSvg.label || 'UniSprint-矢量图示'}.png`, isDark)}
            className="px-2 py-1 rounded-lg hover:bg-[var(--surface)] text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer border border-transparent hover:border-[var(--line-mid)]"
            title="导出 2x 高清 PNG 图片"
          >
            <Download className="w-3 h-3" /> 存 PNG
          </button>
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="px-2 py-1 rounded-lg hover:bg-[var(--surface)] text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer border border-transparent hover:border-[var(--line-mid)]"
            title="下载原始矢量 SVG"
          >
            SVG
          </button>
          <button
            type="button"
            onClick={() => setShowCode((s) => !s)}
            className="px-2 py-1 rounded-lg hover:bg-[var(--surface)] text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
          >
            <Code2 className="w-3 h-3" /> {showCode ? '隐藏源码' : '源码'}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="px-2 py-1 rounded-lg hover:bg-[var(--surface)] text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            {copied ? '已复制' : '复制'}
          </button>
        </div>
      </div>

      <div
        className="p-4 overflow-x-auto flex justify-center cursor-zoom-in bg-[var(--surface)]"
        onClick={() => {
          setZoom(1);
          setLightbox(true);
        }}
        title="点击全屏放大查看"
      >
        <div
          className="w-full flex justify-center [&>svg]:max-w-full [&>svg]:max-h-[460px] [&>svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: safeSvg.html }}
        />
      </div>

      {showCode && (
        <pre className="px-3.5 py-2.5 border-t border-[var(--line)] bg-[var(--bg-soft)] overflow-x-auto text-[11px] font-mono leading-relaxed text-[var(--text-secondary)]">
          {code}
        </pre>
      )}

      {lightbox && (
        <div
          className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-sm flex flex-col p-4 sm:p-6"
          onClick={() => setLightbox(false)}
        >
          <div
            className="max-w-5xl w-full h-full mx-auto rounded-3xl border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow-3)] flex flex-col overflow-hidden animate-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3 border-b border-[var(--line)] bg-[var(--bg-alt)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--text)]">
                <ImageIcon className="w-4 h-4" style={{ color: 'var(--action)' }} />
                <span>{safeSvg.label || 'SVG 矢量图示'} · 全屏高清视图</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(2))))}
                  className="p-1.5 rounded-lg border border-[var(--line-mid)] hover:bg-[var(--surface)] cursor-pointer"
                  title="缩小"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="px-2 py-1 rounded-lg border border-[var(--line-mid)] hover:bg-[var(--surface)] font-mono cursor-pointer"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.2).toFixed(2))))}
                  className="p-1.5 rounded-lg border border-[var(--line-mid)] hover:bg-[var(--surface)] cursor-pointer"
                  title="放大"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => downloadSvgAsPng(safeSvg.html, `${safeSvg.label || 'UniSprint-矢量图示'}.png`, isDark)}
                  className="px-3 py-1.5 rounded-full font-semibold inline-flex items-center gap-1 cursor-pointer ml-1"
                  style={{ background: 'var(--action)', color: 'var(--on-action)' }}
                >
                  <Download className="w-3.5 h-3.5" /> 保存高清 PNG
                </button>
                <button
                  type="button"
                  onClick={() => setLightbox(false)}
                  className="p-1.5 rounded-full hover:bg-[var(--surface)] text-[var(--text-secondary)] cursor-pointer ml-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-6 flex items-center justify-center bg-[var(--surface)]">
              <div
                style={{
                  transform: `scale(${zoom})`,
                  transformOrigin: 'center center',
                  transition: 'transform 140ms ease',
                }}
                dangerouslySetInnerHTML={{ __html: safeSvg.html }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const CodeBlockCard: React.FC<{ lang: string; code: string }> = ({ lang, code }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div className="my-2.5 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] overflow-hidden">
      <div className="px-3 py-1.5 bg-[var(--bg-alt)] border-b border-[var(--line)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
        <span className="font-mono uppercase">{lang || 'code'}</span>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="inline-flex items-center gap-1 hover:text-[var(--text)] cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-[12px] font-mono leading-relaxed text-[var(--text)] whitespace-pre">
        {code}
      </pre>
    </div>
  );
};

const InlineRich: React.FC<{ text: string; glossary?: GlossaryTerm[] }> = ({ text, glossary = [] }) => {
  // Split inline `code` first so backticks render as clean pills and never collide with $ or **
  const parts = text.split(/(`[^`\n]+`)/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
          return (
            <code
              key={idx}
              className="px-1.5 py-0.5 mx-0.5 rounded-md bg-[var(--bg-alt)] border border-[var(--line)] font-mono text-[0.88em] text-[var(--text)]"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <MathText key={idx} text={part} glossary={glossary} />;
      })}
    </>
  );
};

function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const t = line.trim();
  if (!t.includes('-')) return false;
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(t);
}

function parseMarkdownBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code / mermaid block
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const lang = (fenceMatch[1] || '').toLowerCase();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // skip closing ```
      const code = buf.join('\n').trimEnd();
      if (lang === 'mermaid') {
        blocks.push({ type: 'mermaid', code });
      } else if (
        (lang === 'svg' || lang === 'xml' || lang === 'html' || lang === '') &&
        /<svg[\s>]/i.test(code) &&
        /<\/svg>/i.test(code)
      ) {
        blocks.push({ type: 'svg', code });
      } else {
        blocks.push({ type: 'code', lang, code });
      }
      continue;
    }

    // Raw inline / multi-line <svg ...>...</svg> block in Markdown prose
    if (/^<svg(?:\s|>)/i.test(trimmed)) {
      const buf: string[] = [line];
      let hasClose = /<\/svg>/i.test(trimmed);
      i++;
      while (!hasClose && i < lines.length) {
        buf.push(lines[i]);
        if (/<\/svg>/i.test(lines[i])) {
          hasClose = true;
        }
        i++;
      }
      const joinedSvg = buf.join('\n');
      if (hasClose) {
        blocks.push({ type: 'svg', code: joinedSvg });
      } else {
        blocks.push({ type: 'code', lang: 'svg', code: joinedSvg });
      }
      continue;
    }

    // Multi-line $$ ... $$ display math block
    if (trimmed === '$$') {
      const buf: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== '$$') {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: 'math_block', expr: buf.join('\n').trim() });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Heading (# .. ####)
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      blocks.push({ type: 'heading', level: hMatch[1].length, text: hMatch[2].trim() });
      i++;
      continue;
    }

    // GFM Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableCells(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote / Semantic Callout
    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', lines: qLines });
      continue;
    }

    // Unordered or ordered list
    const ulMatch = line.match(/^(\s*)[-*•]\s+(.+)$/);
    const olMatch = line.match(/^(\s*)\d+[.)、]\s+(.+)$/);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items: { indent: number; text: string }[] = [];
      while (i < lines.length) {
        const cur = lines[i];
        const m = ordered
          ? cur.match(/^(\s*)\d+[.)、]\s+(.+)$/)
          : cur.match(/^(\s*)[-*•]\s+(.+)$/);
        if (m) {
          items.push({ indent: Math.min(2, Math.floor(m[1].length / 2)), text: m[2].trim() });
          i++;
        } else if (items.length > 0 && /^\s{2,}\S/.test(cur) && !cur.trim().startsWith('```')) {
          items[items.length - 1].text += ` ${cur.trim()}`;
          i++;
        } else {
          break;
        }
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // Regular paragraph (stop before next structural block)
    const pLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const nxt = lines[i];
      const nt = nxt.trim();
      if (
        !nt ||
        nt.startsWith('```') ||
        /^<svg(?:\s|>)/i.test(nt) ||
        nt === '$$' ||
        /^#{1,4}\s+/.test(nt) ||
        nt.startsWith('>') ||
        /^(-{3,}|\*{3,})$/.test(nt) ||
        /^(\s*)[-*•]\s+/.test(nxt) ||
        /^(\s*)\d+[.)、]\s+/.test(nxt) ||
        (nt.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      pLines.push(nt);
      i++;
    }
    blocks.push({ type: 'paragraph', text: pLines.join('\n') });
  }

  return blocks;
}

export const RichAiMessage: React.FC<RichAiMessageProps> = ({ text, glossary = [], onFixMermaid }) => {
  const blocks = useMemo(() => parseMarkdownBlocks(text), [text]);

  return (
    <div className="space-y-2.5 text-[13.5px] leading-[1.72] text-[var(--text)]">
      {blocks.map((b, idx) => {
        if (b.type === 'mermaid') {
          return <MermaidDiagramCard key={idx} code={b.code} onFixMermaid={onFixMermaid} />;
        }
        if (b.type === 'svg') {
          return <SvgIllustrationCard key={idx} code={b.code} />;
        }
        if (b.type === 'code') {
          return <CodeBlockCard key={idx} lang={b.lang} code={b.code} />;
        }
        if (b.type === 'math_block') {
          return (
            <div key={idx} className="my-2 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--line)] overflow-x-auto">
              <MathText text={`$$${b.expr}$$`} glossary={glossary} />
            </div>
          );
        }
        if (b.type === 'hr') {
          return <hr key={idx} className="my-3 border-[var(--line)]" />;
        }
        if (b.type === 'heading') {
          if (b.level <= 2) {
            return (
              <div
                key={idx}
                className="pt-1.5 pb-1 mt-1 border-b border-[var(--line)] flex items-center gap-2 text-[15px] font-bold text-[var(--text)]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                <span className="w-1 h-4 rounded-full shrink-0" style={{ background: 'var(--dio-mint-deep)' }} />
                <span>
                  <InlineRich text={b.text} glossary={glossary} />
                </span>
              </div>
            );
          }
          return (
            <div key={idx} className="pt-1 text-[13.5px] font-bold text-[var(--text)]">
              <InlineRich text={b.text} glossary={glossary} />
            </div>
          );
        }
        if (b.type === 'table') {
          return (
            <div
              key={idx}
              className="my-2.5 rounded-2xl border border-[var(--line-mid)] bg-[var(--surface)] overflow-hidden shadow-[var(--shadow-1)]"
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead>
                    <tr className="bg-[var(--bg-alt)] border-b border-[var(--line-mid)]">
                      {b.headers.map((h, hi) => (
                        <th key={hi} className="px-3 py-2 font-bold text-[var(--text)] whitespace-nowrap">
                          <InlineRich text={h} glossary={glossary} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, ri) => (
                      <tr
                        key={ri}
                        className="border-b last:border-b-0 border-[var(--line)] hover:bg-[var(--bg-soft)]/70 transition-colors"
                      >
                        {b.headers.map((_, ci) => (
                          <td key={ci} className="px-3 py-2 align-top text-[var(--text-secondary)]">
                            <InlineRich text={row[ci] || ''} glossary={glossary} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        }
        if (b.type === 'blockquote') {
          const joined = b.lines.join('\n');
          const isWarn = /⚠️|陷阱|易混|防坑|注意/.test(joined);
          const isTarget = /🎯|得分|模板|考场|必背|采分/.test(joined);
          const boxStyle = isWarn
            ? { background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)' }
            : isTarget
            ? { background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)' }
            : { background: 'var(--surface)', borderColor: 'var(--line-mid)' };
          const Icon = isWarn ? AlertTriangle : isTarget ? Target : Lightbulb;
          const iconColor = isWarn
            ? 'var(--dio-amber-deep)'
            : isTarget
            ? 'var(--dio-mint-deep)'
            : 'var(--dio-sky-deep, var(--dio-mint-deep))';

          return (
            <div
              key={idx}
              className="my-2 px-3.5 py-2.5 rounded-xl border-l-[3px] flex items-start gap-2.5 text-[12.8px]"
              style={boxStyle}
            >
              <Icon className="w-4 h-4 shrink-0 mt-0.5" style={{ color: iconColor }} />
              <div className="space-y-1 min-w-0 flex-1">
                {b.lines.map((ql, qi) => (
                  <div key={qi}>
                    <InlineRich text={ql} glossary={glossary} />
                  </div>
                ))}
              </div>
            </div>
          );
        }
        if (b.type === 'list') {
          const Tag = b.ordered ? 'ol' : 'ul';
          return (
            <Tag
              key={idx}
              className={`space-y-1.5 pl-4 ${b.ordered ? 'list-decimal' : 'list-disc'} marker:text-[var(--dio-mint-deep)]`}
            >
              {b.items.map((it, ii) => (
                <li
                  key={ii}
                  style={it.indent > 0 ? { marginLeft: `${it.indent * 14}px` } : undefined}
                  className="pl-0.5"
                >
                  <InlineRich text={it.text} glossary={glossary} />
                </li>
              ))}
            </Tag>
          );
        }
        return (
          <p key={idx} className="whitespace-pre-wrap">
            <InlineRich text={b.text} glossary={glossary} />
          </p>
        );
      })}
    </div>
  );
};
