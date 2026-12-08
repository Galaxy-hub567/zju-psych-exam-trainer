import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, Download, History, RotateCcw, Upload } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../components/Toast';
import type { SnapshotItem } from '../types';

interface AdminViewProps {
  onRefresh: () => void;
}

export const AdminView: React.FC<AdminViewProps> = ({ onRefresh }) => {
  const toast = useToast();
  const [snapshots, setSnapshots] = useState<SnapshotItem[]>([]);
  const [jsonInput, setJsonInput] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSnapshots = async () => {
    try {
      const list = await api.getSnapshots();
      setSnapshots(list);
    } catch {
      // ignore initial error
    }
  };

  useEffect(() => {
    loadSnapshots();
  }, []);

  const downloadJson = (data: unknown, filename: string) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadSample = async () => {
    const sample = await api.getSample();
    downloadJson(sample, 'sample_v1.json');
    toast('已下载 sample_v1.json 样例', 'ok');
  };

  const handleExport = async () => {
    const exported = await api.exportBank();
    downloadJson(exported, 'zju_psych_bank_export.json');
    toast('已导出全量题库 JSON', 'ok');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setJsonInput(String(reader.result || ''));
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleImport = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const parsed = JSON.parse(jsonInput);
      const res = await api.importBank(parsed);
      setStatusMsg({
        type: 'ok',
        text: `导入成功：新增 ${res.added} 题，幂等跳过重复 ${res.duplicate} 题，ID冲突保留原题 ${res.conflict} 题，失败 ${res.failed} 题。`,
      });
      toast(`增量导入完成：新增 ${res.added} 题`, 'ok');
      await loadSnapshots();
      onRefresh();
    } catch (e: any) {
      setStatusMsg({
        type: 'err',
        text: `导入已整批回滚（数据库未受影响）：${e.message || 'JSON 格式或 schema 校验失败'}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (id: number) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.rollbackSnapshot(id);
      setStatusMsg({
        type: 'ok',
        text: `已回滚至快照 #${res.restored_snapshot_id}，当前题库共 ${res.question_count} 题。`,
      });
      toast(`已回滚至快照 #${res.restored_snapshot_id}`, 'ok');
      await loadSnapshots();
      onRefresh();
    } catch (e: any) {
      setStatusMsg({ type: 'err', text: e.message || '回滚失败' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text)] flex items-center gap-2" style={{ fontFamily: 'var(--font-display)' }}>
            <Database className="w-5 h-5" style={{ color: 'var(--dio-sky-deep)' }} />
            题库管理、增量导入与版本快照
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            严格遵循 schema_version: 1 契约：支持幂等去重、ID 冲突保护与无效批次整批回滚。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadSample}
            className="dh-btn dh-btn-secondary !min-h-[38px] !px-4 !text-xs"
          >
            <Download className="w-4 h-4" style={{ color: 'var(--dio-sky-deep)' }} />
            下载 v1 导入样例
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="dh-btn !min-h-[38px] !px-4 !text-xs"
            style={{ background: 'var(--dio-sky-deep)', color: 'var(--dio-white)' }}
          >
            <Download className="w-4 h-4" />
            导出全量题库 JSON
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className="p-4 rounded-2xl border text-sm flex items-center gap-2 animate-rise"
          style={
            statusMsg.type === 'ok'
              ? { background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-mint-deep)' }
              : { background: 'var(--dio-coral-tint)', borderColor: 'var(--dio-coral-deep)', color: 'var(--dio-coral-deep)' }
          }
        >
          {statusMsg.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          {statusMsg.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-[var(--text)] flex items-center gap-2">
              <Upload className="w-4 h-4" style={{ color: 'var(--dio-mint-deep)' }} />
              JSON 增量导入
            </h2>
            <label className="cursor-pointer px-3 py-1.5 rounded-full bg-[var(--bg-alt)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]">
              选择 .json 文件
              <input type="file" accept=".json,application/json" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>

          <textarea
            rows={11}
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
            placeholder='粘贴符合 schema_version: 1 的 JSON（包含 "questions": [...]）...'
            className="w-full p-3.5 rounded-2xl border border-[var(--line-mid)] bg-[var(--bg-soft)] font-mono text-xs text-[var(--text)] focus:outline-none focus:border-[var(--dio-mint-deep)]"
          />

          <button
            type="button"
            onClick={handleImport}
            disabled={busy || !jsonInput.trim()}
            className="dh-btn w-full disabled:opacity-50"
            style={{ background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }}
          >
            {busy ? '校验并导入中...' : '校验并增量导入'}
          </button>
        </div>

        <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-4">
          <h2 className="font-bold text-[var(--text)] flex items-center gap-2">
            <History className="w-4 h-4" style={{ color: 'var(--dio-coral-deep)' }} />
            题库版本快照与一键回滚
          </h2>
          <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
            {snapshots.length === 0 ? (
              <div className="text-xs text-[var(--text-muted)] py-8 text-center">暂无快照记录</div>
            ) : (
              snapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="p-3.5 rounded-2xl bg-[var(--bg-soft)] border border-[var(--line)] flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-semibold text-[var(--text)]">
                      #{snap.id} · {snap.label}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums mt-0.5">
                      {snap.created_at} · {snap.question_count} 题
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRollback(snap.id)}
                    className="dh-btn dh-btn-secondary !min-h-[34px] !px-3.5 !text-xs shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    回滚到此版本
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
