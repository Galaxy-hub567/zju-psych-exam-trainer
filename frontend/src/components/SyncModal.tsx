import React, { useEffect, useState } from 'react';
import { Cloud, Copy, Download, RefreshCw, Upload, X } from 'lucide-react';
import { api } from '../api';
import { useToast } from './Toast';

interface SyncModalProps {
  open: boolean;
  onClose: () => void;
  onSynced: () => void;
}

export const SyncModal: React.FC<SyncModalProps> = ({ open, onClose, onSynced }) => {
  const toast = useToast();
  const [syncCode, setSyncCode] = useState<string>(() => {
    try {
      return localStorage.getItem('psystudio.sync_code') || '';
    } catch {
      return '';
    }
  });
  const [pullCode, setPullCode] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handlePush = async () => {
    setBusy(true);
    try {
      const res = await api.syncPush(syncCode || undefined);
      setSyncCode(res.code);
      try {
        localStorage.setItem('psystudio.sync_code', res.code);
      } catch {}
      toast(`已上传当前进度至同步码 ${res.code}`, 'ok');
    } catch (e: any) {
      toast(e.message || '上传失败', 'warn');
    } finally {
      setBusy(false);
    }
  };

  const handlePull = async () => {
    const code = pullCode.trim().toUpperCase();
    if (!code) return;
    setBusy(true);
    try {
      const res = await api.syncPull(code);
      setSyncCode(res.code);
      try {
        localStorage.setItem('psystudio.sync_code', res.code);
        localStorage.setItem('psystudio.progress_backup', JSON.stringify(res.bundle));
      } catch {}
      toast(`已从同步码 ${res.code} 恢复全部进度！`, 'ok');
      onSynced();
      onClose();
    } catch (e: any) {
      toast(e.message || '拉取失败', 'warn');
    } finally {
      setBusy(false);
    }
  };

  const handleExportFile = async () => {
    const bundle = await api.exportProgress();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `psystudio_progress_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('已导出本机学习进度文件', 'ok');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        await api.restoreProgress(parsed);
        try {
          localStorage.setItem('psystudio.progress_backup', JSON.stringify(parsed));
        } catch {}
        toast('已导入学习进度备份并生效！', 'ok');
        onSynced();
        onClose();
      } catch {
        toast('进度文件格式无效', 'warn');
      }
    };
    reader.readAsText(f, 'utf-8');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="max-w-md w-full rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-3)] space-y-5 animate-rise"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--dio-mint-deep)' }}>
              <Cloud className="w-4 h-4" />
              <span>防休眠自动保护 + 跨设备同步</span>
            </div>
            <h2 className="text-lg font-bold text-[var(--text)] mt-0.5" style={{ fontFamily: 'var(--font-display)' }}>
              学习进度备份与同步码
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-[var(--bg-alt)] text-[var(--text-muted)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-secondary)] leading-relaxed p-3 rounded-xl bg-[var(--bg-soft)] border border-[var(--line)]">
          你的打卡、错题队列、遗忘曲线、双语词掌握度与星标清单已<strong>自动实时镜像到本机浏览器</strong>；即使 Render 免费版休眠重启，再次打开也会自动无感恢复。换手机/电脑时可用下方同步码或导出 JSON 接力。
        </p>

        {/* Sync Code Push */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-[var(--text)]">① 生成 / 更新本设备同步码</div>
          <div className="flex items-center gap-2">
            <div className="flex-1 px-3.5 py-2 rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] font-mono text-sm font-bold text-[var(--text)] flex items-center justify-between">
              <span>{syncCode || '尚未生成'}</span>
              {syncCode && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(syncCode);
                    toast('已复制同步码', 'ok');
                  }}
                  className="text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                  title="复制同步码"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handlePush}
              className="dh-btn dh-btn-accent !min-h-[38px] !px-4 !text-xs shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {syncCode ? '更新云端' : '生成同步码'}
            </button>
          </div>
        </div>

        {/* Sync Code Pull */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-[var(--text)]">② 在另一台设备输入同步码拉取</div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={pullCode}
              onChange={(e) => setPullCode(e.target.value.toUpperCase())}
              placeholder="例如 PSY9A4B"
              className="flex-1 px-3.5 py-2 rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] font-mono text-xs text-[var(--text)] focus:outline-none focus:border-[var(--zone-deep)]"
            />
            <button
              type="button"
              disabled={busy || !pullCode.trim()}
              onClick={handlePull}
              className="dh-btn dh-btn-secondary !min-h-[38px] !px-4 !text-xs shrink-0"
            >
              拉取恢复
            </button>
          </div>
        </div>

        {/* Local File Backup */}
        <div className="pt-3 border-t border-[var(--line)] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleExportFile}
            className="dh-btn dh-btn-secondary !min-h-[36px] !px-3.5 !text-xs flex-1"
          >
            <Download className="w-3.5 h-3.5" /> 导出 JSON 备份
          </button>
          <label className="dh-btn dh-btn-secondary !min-h-[36px] !px-3.5 !text-xs flex-1 cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> 导入进度文件
            <input type="file" accept=".json,application/json" onChange={handleImportFile} className="hidden" />
          </label>
        </div>
      </div>
    </div>
  );
};
