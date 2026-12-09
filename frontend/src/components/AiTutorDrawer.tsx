import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  PlusCircle,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api, getStoredAiPrefs } from '../api';
import type { AiProvider, AiStatus, CourseName, GlossaryTerm } from '../types';
import { MathText } from './MathText';
import { useToast } from './Toast';

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
  draft?: any;
  imported?: boolean;
}

interface AiTutorDrawerProps {
  course: CourseName;
  topic: string;
  pageContext: string;
  glossary: GlossaryTerm[];
  onBankUpdated: () => void;
}

export const AiTutorDrawer: React.FC<AiTutorDrawerProps> = ({
  course,
  topic,
  pageContext,
  glossary,
  onBankUpdated,
}) => {
  const toast = useToast();
  const [open, setOpen] = useState(false);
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
  const [interactionId, setInteractionId] = useState<string>('');
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: 'assistant',
      text: '你好！我是你的 **AI 专业课冲刺助教**（桌面版自动直连你的 **ChatGPT 订阅额度 · 零 API 费**，也支持 OpenAI 兼容接口与 Gemini）。我已经自动同步了你当前正在看的科目与考点——直接点下方快捷提问或打字问我。',
    },
  ]);

  const scrollRef = useRef<HTMLDivElement>(null);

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
      // ignore network init errors
    } finally {
      if (forceRefresh) setRefreshingSub(false);
    }
  };

  useEffect(() => {
    loadStatus(false);
  }, []);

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
  }, [messages, sending, open]);

  const chatgptSubReady = Boolean(aiStatus?.chatgpt_sub?.logged_in);
  const effectiveProvider: 'chatgpt_sub' | 'openai_compat' | 'gemini' =
    provider === 'auto'
      ? chatgptSubReady
        ? 'chatgpt_sub'
        : 'gemini'
      : provider;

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

  const statusLabel =
    effectiveProvider === 'chatgpt_sub'
      ? chatgptSubReady
        ? `ChatGPT 订阅额度 · ${subModel === 'chatgpt-sub-deep' ? '深度推理' : '极速对话'}（零 API 费）`
        : 'ChatGPT 订阅未登录（请运行 codex login）'
      : effectiveProvider === 'openai_compat'
      ? `OpenAI 兼容接口 · ${openaiModel || 'gpt-4o-mini'}`
      : `${model} · ${aiStatus?.server_key_configured ? '云端密钥就绪' : apiKey ? '本机 BYOK 就绪' : '待填 Key'}`;

  const saveSettings = () => {
    try {
      localStorage.setItem('psystudio.ai_provider', effectiveProvider);
      localStorage.setItem('psystudio.chatgpt_sub_model', subModel || 'chatgpt-sub-fast');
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
    const prompt =
      customPrompt ||
      `我正在复习《${course}》${topic ? `「${topic}」` : ''}，请用大白话+生活例子讲透当前考点并列出考场得分关键词：\n${pageContext.slice(0, 1400)}`;
    try {
      await navigator.clipboard?.writeText(prompt);
    } catch {}
    const bridge = (window as any)?.pywebview?.api;
    if (bridge?.open_chatgpt_window) {
      try {
        await bridge.open_chatgpt_window(prompt);
        toast('已打开 ChatGPT 订阅伴随窗，并自动预填当前考点上下文（同时已复制剪贴板）', 'ok');
        return;
      } catch {}
    }
    const url = `https://chatgpt.com/?q=${encodeURIComponent(prompt.slice(0, 2200))}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    toast('已在新标签打开 ChatGPT 订阅页面并预填考点上下文', 'ok');
  };

  const sendMessage = async (textToSend?: string) => {
    const q = (textToSend ?? input).trim();
    if (!q || sending) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setSending(true);
    try {
      const res = await api.aiChat({
        message: q,
        context: pageContext,
        provider: effectiveProvider,
        model: activeModel,
        previous_interaction_id: interactionId || undefined,
      });
      if (res.interaction_id) setInteractionId(res.interaction_id);
      setMessages((prev) => [...prev, { role: 'assistant', text: res.reply }]);
    } catch (e: any) {
      const msg = e.message || '调用失败';
      const needConfigHint = !isEngineReady || /401|403|api key/i.test(msg);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: needConfigHint
            ? `⚠️ ${msg}。你可以点击右上角 ⚙ 齿轮切换引擎（推荐使用本机 ChatGPT 订阅额度，零 API 费）。`
            : `⚠️ ${msg}`,
        },
      ]);
      if (!isEngineReady) setShowSettings(true);
    } finally {
      setSending(false);
    }
  };

  const handleGenerateVariant = async () => {
    if (sending) return;
    setMessages((prev) => [
      ...prev,
      { role: 'user', text: `针对当前考点「${course} · ${topic || '核心概念'}」现场出一道全新换情境变式题` },
    ]);
    setSending(true);
    try {
      const res = await api.aiGenerateVariant({
        course,
        topic: topic || '绪论与研究方法',
        base_prompt: pageContext.slice(0, 300),
        model: activeModel,
      });
      const d = res.draft;
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `已生成草稿变式题（已安全暂存至 \`data/drafts/ai_variants.json\`，不污染正式盲测池）：\n\n**题干**：${d.prompt}\n\n${(d.options || [])
            .map((o: string, i: number) => `${String.fromCharCode(65 + i)}. ${o}`)
            .join('\n')}\n\n**答案**：${String.fromCharCode(65 + (d.answer_index || 0))} · **解析**：${d.explanation}`,
          draft: d,
        },
      ]);
    } catch (e: any) {
      setMessages((prev) => [...prev, { role: 'assistant', text: `⚠️ 生成变式题失败：${e.message}` }]);
    } finally {
      setSending(false);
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

  return (
    <>
      {/* Floating Trigger Pill */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-40 dh-btn !min-h-[46px] !px-5 shadow-[var(--shadow-3)] print:hidden"
          style={{ background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }}
          title="打开 AI 边学边问助教 (Alt+A)"
        >
          <Sparkles className="w-4 h-4" />
          <span>{effectiveProvider === 'chatgpt_sub' && chatgptSubReady ? '问 ChatGPT 订阅助教' : '问 AI 冲刺助教'}</span>
          <kbd className="hidden sm:inline px-1.5 py-0.5 rounded bg-white/20 text-[10px] font-mono">Alt+A</kbd>
        </button>
      )}

      {/* Slide-Over Drawer */}
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-[1px] print:hidden" onClick={() => setOpen(false)}>
          <div
            className="w-full max-w-md h-full bg-[var(--surface)] border-l border-[var(--line)] shadow-[var(--shadow-3)] flex flex-col animate-rise"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: 'var(--dio-mint-tint)', color: 'var(--dio-mint-deep)' }}
                >
                  <Bot className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[var(--text)]">AI 冲刺助教</div>
                  <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 truncate">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ background: isEngineReady ? 'var(--dio-mint-deep)' : 'var(--dio-amber-deep)' }}
                    />
                    <span className="truncate">{statusLabel}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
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
                    toast('已开启新对话', 'info');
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

            {/* Active Context Strip */}
            <div className="px-5 py-2 text-[11px] bg-[var(--bg-soft)] border-b border-[var(--line)] text-[var(--text-muted)] truncate">
              当前自动携带上下文：<strong className="text-[var(--text-secondary)]">{course}</strong>
              {topic ? ` · ${topic}` : ''}
            </div>

            {/* Multi-Provider Settings Panel */}
            {showSettings && (
              <div className="p-4 bg-[var(--bg-alt)] border-b border-[var(--line)] space-y-3 text-xs animate-rise">
                <div className="font-semibold text-[var(--text)] flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" style={{ color: 'var(--dio-mint-deep)' }} />
                  选择 AI 引擎（推荐用 ChatGPT 订阅额度，免 API 费）
                </div>

                {/* 3 Provider Tabs */}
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
                        <span>{chatgptSubReady ? '✓ 本机 ChatGPT 订阅额度已就绪（零 API 费）' : '未检测到 ChatGPT 订阅登录'}</span>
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
                          ? '通过官方 Codex OAuth 通道直接消耗你的 ChatGPT Plus/Pro 订阅额度，支持多轮上下文记忆，无需任何 API Key。'
                          : aiStatus?.chatgpt_sub?.detail || '请在本机终端执行 `codex login` 登录 ChatGPT 账号，或点下方「ChatGPT 订阅窗」直接使用网页版。'}
                      </div>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-[var(--text-muted)]">推理档位</span>
                      <select
                        value={subModel}
                        onChange={(e) => setSubModel(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text)]"
                      >
                        {(aiStatus?.chatgpt_sub_models || [
                          { id: 'chatgpt-sub-fast', label: 'ChatGPT 订阅 · 极速对话（推荐 · 约 5–8 秒）' },
                          { id: 'chatgpt-sub-deep', label: 'ChatGPT 订阅 · 深度推理（大题批改 / 一键建课）' },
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

            {/* Message Feed */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((m, idx) => (
                <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className="max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap"
                    style={
                      m.role === 'user'
                        ? { background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }
                        : { background: 'var(--bg-soft)', border: '1px solid var(--line)', color: 'var(--text)' }
                    }
                  >
                    {m.role === 'assistant' ? <MathText text={m.text} glossary={glossary} /> : m.text}
                    {m.draft && (
                      <div className="mt-2.5 pt-2.5 border-t border-[var(--line)]">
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
                  </div>
                </div>
              ))}
              {sending && (
                <div className="text-xs text-[var(--text-muted)] px-2 animate-pulse">
                  {effectiveProvider === 'chatgpt_sub'
                    ? 'ChatGPT 订阅助教正在结合当前课程考纲思考（零 API 费）…'
                    : 'AI 助教正在结合当前课程考纲思考…'}
                </div>
              )}
            </div>

            {/* Quick Smart Prompts */}
            <div className="px-4 py-2 border-t border-[var(--line)] flex flex-wrap gap-1.5 bg-[var(--bg-soft)]">
              <button
                type="button"
                disabled={sending}
                onClick={() => sendMessage('请用大白话和一个生活例子，30秒讲透我当前正在看的这个考点和最容易考的坑。')}
                className="px-2.5 py-1 rounded-full text-[11px] border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--dio-mint-deep)] cursor-pointer"
              >
                大白话讲懂当前考点
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => sendMessage('列出我当前考点考场最容易卡壳的英文原词、缩写和得分关键词。')}
                className="px-2.5 py-1 rounded-full text-[11px] border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--dio-mint-deep)] cursor-pointer"
              >
                必背英文词与踩分点
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={handleGenerateVariant}
                className="px-2.5 py-1 rounded-full text-[11px] border cursor-pointer font-medium"
                style={{ background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)', color: 'var(--dio-amber-deep)' }}
              >
                ✨ 现场出一道变式题
              </button>
              <button
                type="button"
                onClick={() => openChatGptCompanion()}
                className="px-2.5 py-1 rounded-full text-[11px] border cursor-pointer inline-flex items-center gap-1 font-medium"
                style={{ background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-mint-deep)' }}
                title="在原生伴随窗口打开 ChatGPT 网页订阅版，并自动预填当前考点上下文"
              >
                <ExternalLink className="w-3 h-3" /> ChatGPT 订阅窗
              </button>
              <button
                type="button"
                onClick={() => {
                  const prompt = `我正在复习《${course}》${topic ? `「${topic}」` : ''}，当前上下文如下：\n${pageContext}\n\n请用大白话+生活例子帮我讲懂这个考点，并列出考场必背英文术语与防混坑：`;
                  navigator.clipboard?.writeText(prompt);
                  toast('已复制完整考点提问词！', 'ok');
                }}
                className="px-2.5 py-1 rounded-full text-[11px] border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--dio-mint-deep)] cursor-pointer inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" /> 复制提问词
              </button>
            </div>

            {/* Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="p-3 border-t border-[var(--line)] flex items-center gap-2 bg-[var(--surface)]"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="随时问任何概念、公式、英文词或真题..."
                className="flex-1 px-3.5 py-2 rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--dio-mint-deep)]"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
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
