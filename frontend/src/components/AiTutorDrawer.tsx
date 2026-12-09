import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  Flame,
  FlaskConical,
  KeyRound,
  Maximize2,
  Minimize2,
  Network,
  PlusCircle,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Square,
  Table2,
  Target,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { api, getStoredAiPrefs } from '../api';
import type { AiProvider, AiStatus, CourseName, GlossaryTerm } from '../types';
import { RichAiMessage } from './RichAiMessage';
import { useToast } from './Toast';

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
  draft?: any;
  imported?: boolean;
  reasoning?: string;
  meta?: {
    provider?: string;
    model?: string;
    elapsedSec?: number;
  };
}

type WidthMode = 'compact' | 'wide' | 'full';

interface ExternalAskPayload {
  id: number;
  prompt: string;
  displayLabel: string;
  extraContext?: string;
  preferWide?: boolean;
}

interface AiTutorDrawerProps {
  course: CourseName;
  topic: string;
  pageContext: string;
  glossary: GlossaryTerm[];
  externalAsk?: ExternalAskPayload | null;
  onBankUpdated: () => void;
}

const SUB_TIERS = [
  { id: 'chatgpt-sub-fast', short: '极速', icon: Zap, tip: '低推理档位 · 适合快速查词（约 4–6 秒）' },
  { id: 'chatgpt-sub-balanced', short: '标准', icon: Brain, tip: '中推理档位（默认）· 知识图/对比表/机制解析均衡' },
  { id: 'chatgpt-sub-deep', short: '深度', icon: Flame, tip: '高推理档位 · 复杂论述题/理论辨析/全章重构' },
] as const;

export const AiTutorDrawer: React.FC<AiTutorDrawerProps> = ({
  course,
  topic,
  pageContext,
  glossary,
  externalAsk,
  onBankUpdated,
}) => {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [widthMode, setWidthMode] = useState<WidthMode>('wide');
  const [showSettings, setShowSettings] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [refreshingSub, setRefreshingSub] = useState(false);

  const initialPrefs = getStoredAiPrefs();
  const [provider, setProvider] = useState<AiProvider>(initialPrefs.provider);
  const [subModel, setSubModel] = useState(initialPrefs.subModel);
  const [apiKey, setApiKey] = useState(initialPrefs.apiKey);
  const [model, setModel] = useState(initialPrefs.model);
  const [baseUrl, setBaseUrl] = useState(initialPrefs.baseUrl);
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState(initialPrefs.openaiBaseUrl);
  const [openaiModel, setOpenaiModel] = useState(initialPrefs.openaiModel);
  const [openaiKey, setOpenaiKey] = useState(initialPrefs.openaiKey);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [attachContext, setAttachContext] = useState(true);
  const [streamStatus, setStreamStatus] = useState('');
  const [streamReasoning, setStreamReasoning] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [interactionId, setInteractionId] = useState<string>('');
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [expandedReasoning, setExpandedReasoning] = useState<Record<number, boolean>>({});
  const abortCtrlRef = useRef<AbortController | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: 'assistant',
      text: [
        '## 你好！已升级为 **GPT-5 富媒体专业课学习画布**',
        '我已自动载入你当前章节的**微课机制、双语术语、易混对、课件摘录与历年真题档案**，支持直接渲染：**高清可缩放 Mermaid 矢量知识框架图（可导出 PNG）**、**结构化对比表格**、**KaTeX 公式推导**与**考场得分卡片**。',
        '> 💡 **直接点下方快捷工坊按钮体验完整实力**：试试「**全章知识框架图**」、「**易混概念对比表**」或「**实验范式图解**」——桌面版默认走你的 **ChatGPT 订阅额度（零 API 费）**。',
      ].join('\n\n'),
    },
  ]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastExternalIdRef = useRef<number>(0);

  const loadStatus = async (forceRefresh = false) => {
    if (forceRefresh) setRefreshingSub(true);
    try {
      const s = await api.getAiStatus(forceRefresh);
      setAiStatus(s);
      if (!localStorage.getItem('psystudio.gemini_model') && s.default_model) {
        setModel(s.default_model);
      }
      if (forceRefresh) {
        toast(
          s.chatgpt_sub?.logged_in
            ? '已检测到本机 ChatGPT 订阅登录，可直接零 API 费对话！'
            : s.chatgpt_sub?.detail || '未检测到 ChatGPT 订阅登录',
          s.chatgpt_sub?.logged_in ? 'ok' : 'warn'
        );
      }
    } catch {
      // ignore init errors
    } finally {
      if (forceRefresh) setRefreshingSub(false);
    }
  };

  useEffect(() => {
    loadStatus(false);
  }, []);

  // Strict course-level AI session isolation (never carry old thread across courses)
  useEffect(() => {
    setInteractionId('');
  }, [course]);

  useEffect(() => {
    if (!sending) {
      setElapsedSec(0);
      return;
    }
    const t0 = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Number(((Date.now() - t0) / 1000).toFixed(1)));
    }, 100);
    return () => window.clearInterval(timer);
  }, [sending]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, sending, streamStatus, open]);

  const chatgptSubReady = Boolean(aiStatus?.chatgpt_sub?.logged_in);
  const effectiveProvider: 'chatgpt_sub' | 'openai_compat' | 'gemini' =
    provider === 'auto' ? (chatgptSubReady ? 'chatgpt_sub' : 'gemini') : provider;

  const activeModel =
    effectiveProvider === 'chatgpt_sub'
      ? subModel
      : effectiveProvider === 'openai_compat'
      ? openaiModel
      : model;

  const isEngineReady =
    effectiveProvider === 'chatgpt_sub'
      ? chatgptSubReady
      : effectiveProvider === 'openai_compat'
      ? Boolean(openaiBaseUrl.trim())
      : Boolean(apiKey.trim() || aiStatus?.server_key_configured);

  const subTierLabel =
    subModel === 'chatgpt-sub-deep'
      ? '深度思考'
      : subModel === 'chatgpt-sub-fast'
      ? '极速模式'
      : '标准深度';

  const statusLabel =
    effectiveProvider === 'chatgpt_sub'
      ? chatgptSubReady
        ? `GPT-5 订阅额度 · ${subTierLabel}（零 API 费）`
        : 'ChatGPT 订阅未登录（请运行 codex login）'
      : effectiveProvider === 'openai_compat'
      ? `OpenAI 兼容接口 · ${openaiModel || 'gpt-4o-mini'}`
      : `${model} · ${aiStatus?.server_key_configured ? '云端密钥就绪' : apiKey ? '本机 BYOK 就绪' : '待填 Key'}`;

  const selectSubTier = (tierId: string) => {
    setSubModel(tierId);
    try {
      localStorage.setItem('psystudio.chatgpt_sub_model', tierId);
      localStorage.setItem('psystudio.chatgpt_sub_v2', '1');
    } catch {}
    const label = tierId === 'chatgpt-sub-deep' ? '深度思考 (High)' : tierId === 'chatgpt-sub-fast' ? '极速模式 (Low)' : '标准深度 (Medium)';
    toast(`已切换为 GPT-5 ${label}`, 'info');
  };

  const saveSettings = () => {
    try {
      localStorage.setItem('psystudio.ai_provider', effectiveProvider);
      localStorage.setItem('psystudio.chatgpt_sub_model', subModel || 'chatgpt-sub-balanced');
      localStorage.setItem('psystudio.chatgpt_sub_v2', '1');
      if (apiKey.trim()) localStorage.setItem('psystudio.gemini_key', apiKey.trim());
      else localStorage.removeItem('psystudio.gemini_key');
      localStorage.setItem('psystudio.gemini_model', model.trim() || 'gemini-3.8-flash');
      if (baseUrl.trim()) localStorage.setItem('psystudio.gemini_base_url', baseUrl.trim());
      else localStorage.removeItem('psystudio.gemini_base_url');
      localStorage.setItem('psystudio.openai_base_url', openaiBaseUrl.trim() || 'http://127.0.0.1:11434/v1');
      localStorage.setItem('psystudio.openai_model', openaiModel.trim() || 'gpt-4o-mini');
      if (openaiKey.trim()) localStorage.setItem('psystudio.openai_key', openaiKey.trim());
      else localStorage.removeItem('psystudio.openai_key');
    } catch {}
    setProvider(effectiveProvider);
    setInteractionId('');
    setShowSettings(false);
    toast(
      effectiveProvider === 'chatgpt_sub'
        ? '已切换为「ChatGPT 订阅额度直连」（零 API 费）'
        : effectiveProvider === 'openai_compat'
        ? 'OpenAI 兼容接口配置已保存'
        : 'Gemini API 配置已保存',
      'ok'
    );
  };

  const openChatGptCompanion = async (customPrompt?: string) => {
    const fullCopy =
      customPrompt ||
      `我正在复习《${course}》${topic ? `「${topic}」` : ''}，下面是本章知识档案，请用最清晰的逻辑框架+生活化例子+易混对比帮我彻底搞懂：\n\n${pageContext.slice(0, 1800)}`;
    const shortUrlPrompt = `帮我梳理《${course}》${topic ? `「${topic}」` : ''}的核心机制、易混辨析与考场得分关键词（完整上下文已复制到剪贴板，可直接 Ctrl+V 粘贴）`;
    try {
      await navigator.clipboard?.writeText(fullCopy);
    } catch {}
    const bridge = (window as any)?.pywebview?.api;
    if (bridge?.open_chatgpt_window) {
      try {
        await bridge.open_chatgpt_window(shortUrlPrompt);
        toast('已打开 ChatGPT 伴随窗，完整讲义上下文已复制到剪贴板（不经 URL 传输）', 'ok');
        return;
      } catch {}
    }
    const url = `https://chatgpt.com/?q=${encodeURIComponent(shortUrlPrompt)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    toast('已打开 ChatGPT 页面，完整上下文已复制到剪贴板（Ctrl+V 可粘贴）', 'ok');
  };

  const stopGeneration = () => {
    abortCtrlRef.current?.abort();
    abortCtrlRef.current = null;
    setSending(false);
    setStreamStatus('');
    toast('已停止本次生成', 'info');
  };

  const exportChatMarkdown = () => {
    const md = messages
      .slice(1)
      .map((m) => (m.role === 'user' ? `## 提问：${m.text}` : m.text))
      .join('\n\n---\n\n');
    if (!md.trim()) {
      toast('当前还没有对话记录可导出', 'info');
      return;
    }
    const blob = new Blob([`# ${course}${topic ? ` · ${topic}` : ''} — AI 学习画布记录\n\n${md}\n`], {
      type: 'text/markdown;charset=utf-8',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `UniSprint-AI学习记录-${course}.md`;
    a.click();
    toast('已导出对话记录 (.md)', 'ok');
  };

  const sendMessage = async (
    textToSend?: string,
    opts?: { displayLabel?: string; preferWide?: boolean; overrideModel?: string; extraContext?: string }
  ) => {
    const q = (textToSend ?? input).trim();
    if (!q || sending) return;
    if (opts?.preferWide && widthMode === 'compact') {
      setWidthMode('wide');
    }
    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    setMessages((prev) => [...prev, { role: 'user', text: opts?.displayLabel || q }]);
    setSending(true);
    setStreamStatus(
      effectiveProvider === 'chatgpt_sub'
        ? `已接入 ChatGPT 订阅通道（GPT-5 · ${subTierLabel}）...`
        : '正在请求模型并构建可视化回答...'
    );
    setStreamReasoning('');

    const mergedContext = opts?.extraContext
      ? attachContext
        ? `${opts.extraContext}\n\n${pageContext}`
        : opts.extraContext
      : attachContext
      ? pageContext
      : '';

    const ctrl = new AbortController();
    abortCtrlRef.current = ctrl;

    try {
      const res = await api.aiChatStream(
        {
          message: q,
          context: mergedContext,
          provider: effectiveProvider,
          model: opts?.overrideModel || activeModel,
          previous_interaction_id: interactionId || undefined,
        },
        {
          onStatus: (s) => setStreamStatus(s),
          onReasoning: (r) => setStreamReasoning((prev) => (prev ? `${prev}\n${r}` : r)),
          signal: ctrl.signal,
        }
      );
      if (res.interaction_id) setInteractionId(res.interaction_id);
      // Auto-expand to wide canvas if GPT returned a rich Mermaid diagram or Markdown table
      if (widthMode === 'compact' && (/```mermaid/i.test(res.reply) || /\n\|.+\|\n\|[-:| ]+\|/.test(res.reply))) {
        setWidthMode('wide');
      }
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.reply,
          reasoning: res.reasoning || undefined,
          meta: {
            provider: res.provider || effectiveProvider,
            model: res.model || opts?.overrideModel || activeModel,
            elapsedSec: res.elapsed_sec,
          },
        },
      ]);
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
      const msg = e.message || '调用失败';
      const needConfigHint = !isEngineReady || /401|403|api key/i.test(msg);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: needConfigHint
            ? `> ⚠️ **调用失败**：${msg}\n\n你可以点击右上角 ⚙ 齿轮切换引擎（桌面版推荐使用本机 **ChatGPT 订阅额度**，零 API 费）。`
            : `> ⚠️ **调用失败**：${msg}`,
        },
      ]);
      if (!isEngineReady) setShowSettings(true);
    } finally {
      abortCtrlRef.current = null;
      setSending(false);
      setStreamStatus('');
      setStreamReasoning('');
    }
  };

  const handleGenerateVariant = async () => {
    if (sending) return;
    setMessages((prev) => [
      ...prev,
      { role: 'user', text: `✨ 针对「${course} · ${topic || '核心概念'}」现场出一道全新换情境变式题` },
    ]);
    setSending(true);
    setStreamStatus('正在结合本校考纲设计全新情境变式题...');
    try {
      const res = await api.aiGenerateVariant({
        course,
        topic: topic || '绪论与研究方法',
        base_prompt: pageContext.slice(0, 600),
        model: activeModel,
      });
      const d = res.draft;
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `### 现场全新情境变式题（草稿）\n\n**题干**：${d.prompt}\n\n${(d.options || [])
            .map((o: string, i: number) => `- **${String.fromCharCode(65 + i)}.** ${o}`)
            .join('\n')}\n\n> 🎯 **答案：${String.fromCharCode(65 + (d.answer_index || 0))}** · ${d.explanation}`,
          draft: d,
        },
      ]);
    } catch (e: any) {
      setMessages((prev) => [...prev, { role: 'assistant', text: `> ⚠️ 生成变式题失败：${e.message}` }]);
    } finally {
      setSending(false);
      setStreamStatus('');
    }
  };

  const handleImportDraft = async (msgIdx: number, draft: any) => {
    try {
      await api.importBank({ schema_version: 1, questions: [draft] });
      setMessages((prev) => prev.map((m, i) => (i === msgIdx ? { ...m, imported: true } : m)));
      toast('已审阅并导入正式题库！', 'ok');
      onBankUpdated();
    } catch (e: any) {
      toast(e.message || '导入失败', 'warn');
    }
  };

  const widthClass =
    widthMode === 'full'
      ? 'w-[96vw] max-w-[1380px]'
      : widthMode === 'wide'
      ? 'w-full max-w-[860px]'
      : 'w-full max-w-[540px]';

  const cycleWidth = () => {
    setWidthMode((m) => (m === 'compact' ? 'wide' : m === 'wide' ? 'full' : 'compact'));
  };

  useEffect(() => {
    if (!externalAsk || externalAsk.id === lastExternalIdRef.current) return;
    lastExternalIdRef.current = externalAsk.id;
    setOpen(true);
    if (externalAsk.preferWide) setWidthMode('wide');
    void sendMessage(externalAsk.prompt, {
      displayLabel: externalAsk.displayLabel,
      preferWide: externalAsk.preferWide,
      extraContext: externalAsk.extraContext,
    });
  }, [externalAsk]);

  return (
    <>
      {/* Floating Trigger Pill */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-16 lg:bottom-5 right-5 z-40 dh-btn dh-btn-accent !min-h-[42px] !px-4 shadow-[var(--shadow-2)] print:hidden"
          title="打开 AI 学习画布 (Alt+A)"
        >
          <Sparkles className="w-4 h-4" />
          <span>AI 学习画布</span>
          <kbd className="hidden sm:inline px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-mono">Alt+A</kbd>
        </button>
      )}

      {/* Expandable Study Canvas Slide-Over */}
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-[2px] print:hidden"
          onClick={() => setOpen(false)}
        >
          <div
            className={`${widthClass} h-full bg-[var(--surface)] border-l border-[var(--line)] shadow-[var(--shadow-3)] flex flex-col transition-[max-width,width] duration-200 animate-rise`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Studio Header */}
            <div className="px-5 py-3.5 border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-2 bg-[var(--surface)]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 shadow-[var(--shadow-1)]"
                  style={{ background: 'var(--dio-mint-tint)', color: 'var(--dio-mint-deep)' }}
                >
                  <Bot className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[var(--text)]" style={{ fontFamily: 'var(--font-display)' }}>
                      AI 冲刺学习画布
                    </span>
                    <span
                      className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold"
                      style={{ background: 'var(--dio-mint-tint)', color: 'var(--dio-mint-deep)' }}
                    >
                      Mermaid 矢量图 · 表格 · 公式
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 truncate mt-0.5">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ background: isEngineReady ? 'var(--dio-mint-deep)' : 'var(--dio-amber-deep)' }}
                    />
                    <span className="truncate">{statusLabel}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {/* 1-Click GPT-5 Reasoning Depth Switcher */}
                {effectiveProvider === 'chatgpt_sub' && chatgptSubReady && (
                  <div className="hidden sm:inline-flex items-center p-0.5 rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[11px]">
                    {SUB_TIERS.map((tier) => {
                      const active = subModel === tier.id;
                      const TIcon = tier.icon;
                      return (
                        <button
                          key={tier.id}
                          type="button"
                          onClick={() => selectSubTier(tier.id)}
                          title={tier.tip}
                          className="px-2 py-1 rounded-full inline-flex items-center gap-1 font-medium cursor-pointer transition-colors"
                          style={
                            active
                              ? { background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }
                              : { color: 'var(--text-secondary)' }
                          }
                        >
                          <TIcon className="w-3 h-3" />
                          <span>{tier.short}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <button
                  type="button"
                  onClick={cycleWidth}
                  title={widthMode === 'compact' ? '展开为宽屏画布' : widthMode === 'wide' ? '展开为全屏工作台' : '切换为标准侧栏'}
                  className="px-2.5 py-1.5 rounded-full hover:bg-[var(--bg-alt)] border border-[var(--line)] text-[11px] text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
                >
                  {widthMode === 'full' ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5" />
                      <span className="hidden md:inline">收窄</span>
                    </>
                  ) : widthMode === 'wide' ? (
                    <>
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span className="hidden md:inline">全屏</span>
                    </>
                  ) : (
                    <>
                      <Columns2 className="w-3.5 h-3.5" />
                      <span className="hidden md:inline">宽屏</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={exportChatMarkdown}
                  title="导出对话记录为 Markdown"
                  className="p-2 rounded-[8px] hover:bg-[var(--bg-alt)] text-[var(--text-secondary)] cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettings((s) => !s)}
                  title="切换 AI 引擎（ChatGPT 订阅 / OpenAI 兼容 / Gemini）"
                  className="p-2 rounded-full hover:bg-[var(--bg-alt)] text-[var(--text-secondary)] cursor-pointer"
                >
                  <Settings2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInteractionId('');
                    setMessages([messages[0]]);
                    toast('已开启新对话线程', 'info');
                  }}
                  title="清空对话"
                  className="p-2 rounded-full hover:bg-[var(--bg-alt)] text-[var(--text-secondary)] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-2 rounded-full hover:bg-[var(--bg-alt)] text-[var(--text-secondary)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Active Grounded Knowledge Dossier Strip (User-Controllable!) */}
            <div className="px-5 py-2 text-[11.5px] bg-[var(--bg-soft)] border-b border-[var(--divider)] flex flex-wrap items-center justify-between gap-2 text-[var(--text-muted)]">
              <div className="truncate">
                {attachContext ? (
                  <>
                    发送时附带本章档案：<strong className="text-[var(--text)]">{course}</strong>
                    {topic ? ` · ${topic}` : ''}（{pageContext.length} 字）
                  </>
                ) : (
                  <span>已关闭自动附带上下文（仅发送你输入的提问）</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setAttachContext((v) => !v)}
                className="px-2 py-0.5 rounded-[6px] border border-[var(--divider)] bg-[var(--surface)] text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--control-border)] cursor-pointer shrink-0"
              >
                {attachContext ? '移除本章上下文' : '+ 附带本章上下文'}
              </button>
            </div>

            {/* Multi-Provider Settings Panel */}
            {showSettings && (
              <div className="p-4 bg-[var(--bg-alt)] border-b border-[var(--line)] space-y-3 text-xs animate-rise">
                <div className="font-semibold text-[var(--text)] flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" style={{ color: 'var(--dio-mint-deep)' }} />
                  选择 AI 引擎（桌面版默认走 ChatGPT 订阅额度，零 API 费）
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'chatgpt_sub' as const, label: 'ChatGPT 订阅' },
                    { id: 'openai_compat' as const, label: 'OpenAI 兼容' },
                    { id: 'gemini' as const, label: 'Gemini API' },
                  ].map((tab) => {
                    const active = effectiveProvider === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setProvider(tab.id)}
                        className="px-2 py-1.5 rounded-xl font-semibold border cursor-pointer text-[11px] transition-colors"
                        style={
                          active
                            ? { background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-mint-deep)' }
                            : { background: 'var(--surface)', borderColor: 'var(--line-mid)', color: 'var(--text-secondary)' }
                        }
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {effectiveProvider === 'chatgpt_sub' && (
                  <div className="space-y-2.5">
                    <div
                      className="p-2.5 rounded-xl border text-[11px] leading-relaxed"
                      style={
                        chatgptSubReady
                          ? { background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)', color: 'var(--text)' }
                          : { background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)', color: 'var(--text)' }
                      }
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span>{chatgptSubReady ? '✓ 本机 ChatGPT 订阅额度已就绪（GPT-5 · 零 API 费）' : '未检测到 ChatGPT 订阅登录'}</span>
                        <button
                          type="button"
                          onClick={() => loadStatus(true)}
                          disabled={refreshingSub}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--line-mid)] text-[10px] cursor-pointer"
                        >
                          <RefreshCw className={`w-3 h-3 ${refreshingSub ? 'animate-spin' : ''}`} /> 检测
                        </button>
                      </div>
                      <div className="text-[var(--text-secondary)] mt-1">
                        {chatgptSubReady
                          ? '通过官方 Codex OAuth 通道调用旗舰 GPT-5，消耗你的 ChatGPT Plus/Pro 订阅额度，支持标准/深度推理、多轮记忆与矢量 Mermaid 知识图渲染。'
                          : aiStatus?.chatgpt_sub?.detail || '请在本机终端执行 `codex login` 登录 ChatGPT 账号，或点下方「ChatGPT 原生窗」。'}
                      </div>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-[var(--text-muted)]">推理深度档位</span>
                      <select
                        value={subModel}
                        onChange={(e) => setSubModel(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text)]"
                      >
                        {(aiStatus?.chatgpt_sub_models || [
                          { id: 'chatgpt-sub-balanced', label: 'GPT-5 订阅 · 标准深度（默认推荐 · 逻辑+图表均衡）' },
                          { id: 'chatgpt-sub-deep', label: 'GPT-5 订阅 · 深度思考（难题拆解 / 论述题 / 知识体系）' },
                          { id: 'chatgpt-sub-fast', label: 'GPT-5 订阅 · 极速查询（快速释义 / 约 4–6 秒）' },
                        ]).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}

                {effectiveProvider === 'openai_compat' && (
                  <div className="space-y-2.5">
                    <label className="block space-y-1">
                      <span className="text-[var(--text-muted)]">OpenAI 兼容 Base URL（Ollama / LM Studio / 自建网关）</span>
                      <input
                        type="text"
                        value={openaiBaseUrl}
                        onChange={(e) => setOpenaiBaseUrl(e.target.value)}
                        placeholder="http://127.0.0.1:11434/v1"
                        className="w-full px-3 py-1.5 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] font-mono text-[var(--text)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[var(--text-muted)]">模型名称</span>
                      <input
                        type="text"
                        value={openaiModel}
                        onChange={(e) => setOpenaiModel(e.target.value)}
                        placeholder="gpt-4o-mini / qwen2.5:7b"
                        className="w-full px-3 py-1.5 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] font-mono text-[var(--text)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[var(--text-muted)]">API Key（本地 Ollama 可留空）</span>
                      <input
                        type="password"
                        value={openaiKey}
                        onChange={(e) => setOpenaiKey(e.target.value)}
                        placeholder="sk-...（可留空）"
                        className="w-full px-3 py-1.5 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] font-mono text-[var(--text)]"
                      />
                    </label>
                  </div>
                )}

                {effectiveProvider === 'gemini' && (
                  <div className="space-y-2.5">
                    <label className="block space-y-1">
                      <span className="text-[var(--text-muted)]">模型选择</span>
                      <select
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text)]"
                      >
                        {(aiStatus?.supported_models || [
                          { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash（免费可用 · 默认推荐）' },
                          { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite（免费可用 · 极速轻量）' },
                          { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon（需付费层 · 最强深度推理）' },
                          { id: 'gemini-4-neon', label: 'Gemini 4 Neon（需付费层 · 高效旗舰推理）' },
                        ]).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[var(--text-muted)]">
                        Gemini API Key（仅存本机；
                        <a
                          href="https://aistudio.google.com/apikey"
                          target="_blank"
                          rel="noreferrer"
                          className="underline ml-1"
                          style={{ color: 'var(--dio-mint-deep)' }}
                        >
                          去 AI Studio 免费领取
                        </a>
                        ）
                      </span>
                      <input
                        type="password"
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        placeholder={aiStatus?.server_key_configured ? '服务端已配好，此处留空即可' : 'AIza...'}
                        className="w-full px-3 py-1.5 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] font-mono text-[var(--text)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[var(--text-muted)]">可选中转 Base URL（留空直连官方 Google API）</span>
                      <input
                        type="text"
                        value={baseUrl}
                        onChange={(e) => setBaseUrl(e.target.value)}
                        placeholder="https://generativelanguage.googleapis.com"
                        className="w-full px-3 py-1.5 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] font-mono text-[var(--text)]"
                      />
                    </label>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowSettings(false)}
                    className="px-3 py-1.5 rounded-full border border-[var(--line-mid)] text-[var(--text-secondary)] cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={saveSettings}
                    className="px-3.5 py-1.5 rounded-full font-semibold cursor-pointer"
                    style={{ background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }}
                  >
                    保存配置
                  </button>
                </div>
              </div>
            )}

            {/* Message Canvas Feed */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {messages.map((m, idx) => (
                <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  {m.role === 'user' ? (
                    <div
                      className="max-w-[82%] rounded-2xl rounded-br-md px-4 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap shadow-[var(--shadow-1)]"
                      style={{ background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }}
                    >
                      {m.text}
                    </div>
                  ) : (
                    <div className="w-full max-w-[96%] rounded-2xl rounded-bl-md px-4 py-3.5 bg-[var(--bg-soft)] border border-[var(--line)] shadow-[var(--shadow-1)] space-y-2.5">
                      {/* Optional Collapsible GPT Reasoning Trace */}
                      {m.reasoning && (
                        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] overflow-hidden text-[11.5px]">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedReasoning((prev) => ({ ...prev, [idx]: !prev[idx] }))
                            }
                            className="w-full px-3 py-1.5 flex items-center justify-between text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              <Brain className="w-3.5 h-3.5" style={{ color: 'var(--dio-mint-deep)' }} />
                              GPT-5 深度思考脉络
                            </span>
                            {expandedReasoning[idx] ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {expandedReasoning[idx] && (
                            <div className="px-3 pb-2.5 pt-1 border-t border-[var(--line)] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                              {m.reasoning}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Full Rich Markdown + KaTeX + Tables + Interactive Mermaid SVG */}
                      <RichAiMessage
                        text={m.text}
                        glossary={glossary}
                        onFixMermaid={(broken) =>
                          sendMessage(
                            `上面生成的 Mermaid 代码渲染报错，请仅修复语法问题并重新输出一段标准可渲染的 \`\`\`mermaid flowchart TD\`\`\` 代码（节点标签全部用双引号，禁止 HTML 标签）：\n\n\`\`\`mermaid\n${broken}\n\`\`\``,
                            { displayLabel: '自动修复 Mermaid 矢量图语法' }
                          )
                        }
                      />

                      {m.draft && (
                        <div className="pt-2.5 border-t border-[var(--line)]">
                          {m.imported ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: 'var(--dio-mint-deep)' }}>
                              <CheckCircle2 className="w-3.5 h-3.5" /> 已导入正式题库
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleImportDraft(idx, m.draft)}
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer"
                              style={{ background: 'var(--dio-mint-tint)', color: 'var(--dio-mint-deep)' }}
                            >
                              <PlusCircle className="w-3.5 h-3.5" /> 审阅无误，一键导入正式题库
                            </button>
                          )}
                        </div>
                      )}

                      {/* Editorial Per-Message Action Footer */}
                      {idx > 0 && (
                        <div className="pt-2 border-t border-[var(--line)]/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                          <div className="flex items-center gap-2">
                            {m.meta?.provider && (
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--line)]">
                                {m.meta.provider === 'chatgpt_sub'
                                  ? `GPT-5 订阅 · ${
                                      m.meta.model === 'chatgpt-sub-deep'
                                        ? '深度'
                                        : m.meta.model === 'chatgpt-sub-fast'
                                        ? '极速'
                                        : '标准'
                                    }`
                                  : m.meta.model || m.meta.provider}
                                {m.meta.elapsedSec ? ` · ${m.meta.elapsedSec}s` : ''}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(m.text);
                                setCopiedIdx(idx);
                                setTimeout(() => setCopiedIdx(null), 1500);
                              }}
                              className="px-2 py-0.5 rounded-full hover:bg-[var(--surface)] border border-transparent hover:border-[var(--line)] inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copiedIdx === idx ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                              {copiedIdx === idx ? '已复制' : '复制'}
                            </button>
                            <button
                              type="button"
                              disabled={sending}
                              onClick={() =>
                                sendMessage('基于你刚才的讲解，请进一步深挖一个最容易在期末压轴论述题考到的深层实验机制或理论争议，并给出标准答题采分句。', {
                                  displayLabel: '追问：深挖压轴考点与采分句',
                                })
                              }
                              className="px-2 py-0.5 rounded-full hover:bg-[var(--surface)] border border-transparent hover:border-[var(--line)] cursor-pointer"
                            >
                              再深挖一层
                            </button>
                            <button
                              type="button"
                              disabled={sending}
                              onClick={() =>
                                sendMessage('把上面的内容浓缩成一张「考前 60 秒速记卡」Markdown 表格（包含：核心术语中英 / 一句话本质 / 必考陷阱 / 得分口诀）。', {
                                  displayLabel: '转为 60 秒考场速记卡',
                                  preferWide: true,
                                })
                              }
                              className="px-2 py-0.5 rounded-full hover:bg-[var(--surface)] border border-transparent hover:border-[var(--line)] cursor-pointer"
                            >
                              转速记卡
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {/* Live Streaming Progress Card with Stop Button */}
              {sending && (
                <div className="rounded-[10px] border border-[var(--divider)] bg-[var(--bg-soft)] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-medium text-[var(--text)]">
                      <span>{streamStatus || '正在检索资料并生成结构化回答…'}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)]">{elapsedSec.toFixed(1)}s</span>
                      <button
                        type="button"
                        onClick={stopGeneration}
                        className="px-2 py-0.5 rounded-[6px] border border-[var(--divider)] bg-[var(--surface)] text-[11px] text-[var(--error)] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Square className="w-2.5 h-2.5 fill-current" /> 停止
                      </button>
                    </div>
                  </div>
                  {streamReasoning && (
                    <div className="text-[11.5px] text-[var(--text-secondary)] bg-[var(--surface)] rounded-[8px] p-2.5 border border-[var(--divider)] max-h-28 overflow-y-auto whitespace-pre-wrap">
                      {streamReasoning}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Pro Study Studio Quick Action Deck */}
            <div className="px-4 py-2.5 border-t border-[var(--line)] flex flex-wrap gap-1.5 bg-[var(--bg-soft)]">
              <button
                type="button"
                disabled={sending}
                onClick={() =>
                  sendMessage(
                    `请严格基于当前《${course}》「${topic || '本章'}」的本校知识档案，为我生成一份**旗舰级全章知识框架图与深度导览**：\n1. 先用一段 \`\`\`mermaid flowchart TD\`\`\` 画出结构清晰、分层合理的矢量知识脉络图（用 subgraph 分区，节点包含中英关键术语）；\n2. 用一个 Markdown 表格梳理本章核心理论/方法/实验范式（维度：核心机制、代表实验/人物、英文原词、考场怎么考）；\n3. 用 > ⚠️ 引用块点出 3 个最容易丢分的辨析陷阱，并用 > 🎯 给出一段可直接背诵的考场总述模板。`,
                    {
                      displayLabel: `🗺️ 全章知识框架图：${course} · ${topic || '当前章节'}`,
                      preferWide: true,
                    }
                  )
                }
                className="px-2.5 py-1 rounded-full text-[11px] border font-semibold cursor-pointer inline-flex items-center gap-1"
                style={{ background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-mint-deep)' }}
              >
                <Network className="w-3 h-3" /> 全章知识框架图
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() =>
                  sendMessage(
                    `请针对《${course}》「${topic || '本章'}」最容易考混的核心概念与理论，制作一张**高密度 Markdown 对比矩阵表**（包含：概念中英名、核心差异、经典实验/证据、一眼区分口诀），并在最后用 > ⚠️ 提醒 2 个最狠的选择题/简答题混淆坑。`,
                    {
                      displayLabel: `⚔️ 易混概念对比表：${topic || course}`,
                      preferWide: true,
                    }
                  )
                }
                className="px-2.5 py-1 rounded-full text-[11px] border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--dio-mint-deep)] cursor-pointer inline-flex items-center gap-1"
              >
                <Table2 className="w-3 h-3" /> 易混概念对比表
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() =>
                  sendMessage(
                    `请拆解《${course}》「${topic || '本章'}」最核心的 1–2 个必考实验范式/研究方法：用 \`\`\`mermaid flowchart LR\`\`\` 画出【自变量操纵 → 被试任务/刺激呈现 → 因变量指标 → 经典实验结果 → 推翻/支持的理论结论】完整实验流程图，再用表格总结答题必写中英关键词。`,
                    {
                      displayLabel: `🧪 实验范式图解：${topic || course}`,
                      preferWide: true,
                    }
                  )
                }
                className="px-2.5 py-1 rounded-full text-[11px] border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--dio-mint-deep)] cursor-pointer inline-flex items-center gap-1"
              >
                <FlaskConical className="w-3 h-3" /> 实验范式图解
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() =>
                  sendMessage(
                    `请围绕《${course}》「${topic || '本章'}」最常考的简答/论述大题，给出一套**可直接照搬上卷的 90 分踩分模板**：包含①必背双语关键词清单、②总-分-例-结四段式满分示范答案、③阅卷老师重点找的采分点清单。`,
                    { displayLabel: `🎯 满分大题模板：${topic || course}` }
                  )
                }
                className="px-2.5 py-1 rounded-full text-[11px] border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--dio-mint-deep)] cursor-pointer inline-flex items-center gap-1"
              >
                <Target className="w-3 h-3" /> 满分大题模板
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={handleGenerateVariant}
                className="px-2.5 py-1 rounded-full text-[11px] border cursor-pointer font-medium inline-flex items-center gap-1"
                style={{ background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)', color: 'var(--dio-amber-deep)' }}
              >
                <Sparkles className="w-3 h-3" /> 现场出变式题
              </button>
              <button
                type="button"
                onClick={() => openChatGptCompanion()}
                className="px-2.5 py-1 rounded-full text-[11px] border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--dio-mint-deep)] cursor-pointer inline-flex items-center gap-1"
                title="在原生伴随窗口打开官方 ChatGPT 网页订阅版，并自动预填本章档案"
              >
                <ExternalLink className="w-3 h-3" /> ChatGPT 原生窗
              </button>
            </div>

            {/* Multi-line Auto-Growing Input Area */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="p-3 border-t border-[var(--line)] flex items-end gap-2 bg-[var(--surface)]"
            >
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(132, e.target.scrollHeight)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                placeholder="随时发问、贴入真题大题或要求画知识框架图（Enter 发送，Shift+Enter 换行）..."
                className="flex-1 px-4 py-2.5 rounded-2xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[13px] text-[var(--text)] focus:outline-none focus:border-[var(--dio-mint-deep)] resize-none leading-relaxed"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45 shadow-[var(--shadow-1)]"
                style={{ background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }}
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
