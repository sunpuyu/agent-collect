window.__ModuleLoader__.load({
  id: '@local/dsh-xing-video',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const Fragment = React.Fragment;
    const NS = 'xing-video';

    /** UI dictionary; the active locale comes from the Client locale service. */
    const DICT = {
      zh: {
        open: '视频工坊',
        title: 'Xing 视频工坊',
        subtitle: 'Xing-Video2.0 · 异步生成',
        tabCreate: '生成',
        tabTasks: '任务',
        tabSettings: '设置',
        prompt: '提示词',
        promptPh: '描述你想生成的画面，例如：一只柯基犬在夕阳下的沙滩上奔跑，海浪拍打岸边，镜头跟随小狗',
        mode: '模式',
        modeText: '文生视频',
        modeFirst: '首帧生视频',
        modeLast: '尾帧生视频',
        modeBoth: '首尾帧生视频',
        firstFrame: '首帧图片 URL',
        lastFrame: '尾帧图片 URL',
        imageHint: '必须是公网可访问的图片地址；有图片时画幅自适应，不再提交 ratio。',
        lastFrameRisk: '实测提示：当前服务对尾帧/首尾帧会返回「算法回调数据处理异常」，失败时可改用首帧模式。',
        duration: '时长（秒）',
        ratio: '画幅',
        resolution: '分辨率',
        seed: '随机种子',
        seedHint: '-1 表示随机',
        promptExtend: '提示词智能改写',
        watermark: '显式水印',
        create: '开始生成',
        creating: '提交中…',
        tasks: '任务',
        empty: '还没有任务。到「生成」页创建第一条视频。',
        refresh: '刷新',
        refreshAll: '刷新全部',
        preview: '预览',
        hide: '收起',
        download: '下载',
        copy: '复制链接',
        copied: '已复制',
        remove: '删除',
        statusPending: '排队中',
        statusRunning: '生成中',
        statusSucceeded: '已完成',
        statusFailed: '失败',
        statusUnknown: '未知',
        settingsTitle: 'API Key',
        keyConfigured: '已配置',
        keyMissing: '未配置',
        keyPlaceholder: '粘贴 Xing-Video2.0 的 API Key',
        saveKey: '保存 Key',
        clearKey: '清除 Key',
        keySaved: '已保存到 DSH 凭据',
        keyCleared: '已清除',
        keyOnlyHint: 'Key 只保存在 DSH 凭据中，不会写入配置文件，也不会回显。',
        videoUrl: '视频地址',
        localFile: '本地文件',
        usage: '用量',
        error: '错误',
        networkError: '请求失败',
        close: '关闭',
        retryDownload: '重试下载',
        downloading: '下载中…',
        requiredPrompt: '请先填写提示词',
        requiredImage: '该模式需要图片 URL',
        goSettings: '去设置',
      },
      en: {
        open: 'Video studio',
        title: 'Xing video studio',
        subtitle: 'Xing-Video2.0 · async generation',
        tabCreate: 'Create',
        tabTasks: 'Tasks',
        tabSettings: 'Settings',
        prompt: 'Prompt',
        promptPh: 'Describe the shot, for example: a corgi running on a beach at sunset, camera tracking the dog',
        mode: 'Mode',
        modeText: 'Text to video',
        modeFirst: 'First frame',
        modeLast: 'Last frame',
        modeBoth: 'First + last frame',
        firstFrame: 'First-frame image URL',
        lastFrame: 'Last-frame image URL',
        imageHint: 'Use public image URLs; aspect ratio adapts when images are supplied and ratio is omitted.',
        lastFrameRisk: 'Note: the deployed service currently fails last-frame/first+last requests with an internal error; fall back to first-frame mode if it fails.',
        duration: 'Duration (s)',
        ratio: 'Aspect ratio',
        resolution: 'Resolution',
        seed: 'Seed',
        seedHint: '-1 means random',
        promptExtend: 'Prompt rewriting',
        watermark: 'Visible watermark',
        create: 'Generate',
        creating: 'Submitting…',
        tasks: 'Tasks',
        empty: 'No tasks yet. Create your first video from the Create tab.',
        refresh: 'Refresh',
        refreshAll: 'Refresh all',
        preview: 'Preview',
        hide: 'Hide',
        download: 'Download',
        copy: 'Copy URL',
        copied: 'Copied',
        remove: 'Delete',
        statusPending: 'Pending',
        statusRunning: 'Running',
        statusSucceeded: 'Succeeded',
        statusFailed: 'Failed',
        statusUnknown: 'Unknown',
        settingsTitle: 'API key',
        keyConfigured: 'Configured',
        keyMissing: 'Not configured',
        keyPlaceholder: 'Paste the Xing-Video2.0 API key',
        saveKey: 'Save key',
        clearKey: 'Clear key',
        keySaved: 'Saved to DSH credentials',
        keyCleared: 'Cleared',
        keyOnlyHint: 'The key lives in DSH credentials only; it is never written to configuration or echoed back.',
        videoUrl: 'Video URL',
        localFile: 'Local file',
        usage: 'Usage',
        error: 'Error',
        networkError: 'Request failed',
        close: 'Close',
        retryDownload: 'Retry download',
        downloading: 'Downloading…',
        requiredPrompt: 'Enter a prompt first',
        requiredImage: 'This mode needs an image URL',
        goSettings: 'Open settings',
      },
    };

    /**
     * Slot locale injection hands us a `t(key)` function; components below use a
     * plain label object. Accept either shape so a missing dictionary still
     * renders readable Chinese instead of blank controls.
     */
    function labels(t) {
      if (typeof t !== 'function') return t && t.title ? t : DICT.zh;
      const out = {};
      for (const key of Object.keys(DICT.zh)) {
        const value = t(key);
        out[key] = value && value !== key ? value : DICT.zh[key];
      }
      return out;
    }

    // ---- open state shared by the sidebar button and the overlay panel ----
    let panelOpen = false;
    const openSubscribers = new Set();
    function setPanelOpen(value) {
      if (panelOpen === value) return;
      panelOpen = value;
      for (const fn of openSubscribers) fn();
    }
    function usePanelOpen() {
      return React.useSyncExternalStore(
        (cb) => {
          openSubscribers.add(cb);
          return () => openSubscribers.delete(cb);
        },
        () => panelOpen,
        () => panelOpen,
      );
    }

    // ---- tiny http helper ----
    async function api(path, options) {
      const response = await fetch(path, {
        credentials: 'same-origin',
        ...options,
        headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
      });
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (!response.ok) {
        const message = payload?.message || payload?.error || `HTTP ${response.status}`;
        throw new Error(message);
      }
      if (payload && payload.ok === false) throw new Error(payload.message || payload.error || 'Request failed');
      return payload;
    }

    const statusLabel = (t, status) => {
      switch (status) {
        case 'PENDING': return t.statusPending;
        case 'RUNNING': return t.statusRunning;
        case 'SUCCEEDED': return t.statusSucceeded;
        case 'FAILED': return t.statusFailed;
        default: return t.statusUnknown;
      }
    };

    /**
     * Panel CSS mirrors the shipped Settings surface: layer-2 panel, mask +
     * blur, 54px header, 32px inputs with 0.5px borders, 36px primary buttons
     * filled with --dsw-alias-button-primary-fill and drawn with
     * --dsw-alias-label-primary-foreground text.
     */
    const CSS = `
      .xv-backdrop {
        position: absolute; inset: 0; z-index: 60;
        display: flex; align-items: center; justify-content: center;
        padding: 24px; overflow: auto;
        background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.28));
        backdrop-filter: var(--dsw-mask-blur, blur(2px));
      }
      .xv-panel {
        position: relative; display: flex; flex-direction: column;
        width: 800px; max-width: calc(100vw - 48px);
        max-height: calc(100vh - 48px);
        background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-overlay));
        color: var(--dsw-alias-label-primary);
        border-radius: var(--dsw-radius-panel, 16px);
        box-shadow: var(--dsw-elevation-prominent, 0 24px 64px rgba(0, 0, 0, 0.28));
        overflow: hidden;
      }
      .xv-panel:focus { outline: none; }
      .xv-header {
        flex: none; display: flex; align-items: flex-start; gap: 8px;
        padding: 18px 14px 8px 24px; box-sizing: border-box;
      }
      .xv-header-main { min-width: 0; display: flex; flex-direction: column; gap: 0; }
      .xv-title { font-size: 16px; line-height: 24px; font-weight: 500; color: var(--dsw-alias-label-primary); }
      .xv-subtitle { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
      .xv-close {
        flex: none; margin-left: auto; width: 28px; height: 28px; padding: 0;
        border: none; border-radius: var(--dsw-radius-sm, 6px);
        background: transparent; color: var(--dsw-alias-label-primary);
        font: inherit; font-size: 18px; line-height: 1; cursor: pointer;
      }
      .xv-close:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-1)); }
      .xv-close:focus-visible {
        outline: none;
        box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
      }
      .xv-tabs { flex: none; display: flex; gap: 4px; padding: 8px 24px 0; }
      .xv-tab {
        height: 32px; padding: 0 12px; border: none;
        border-radius: var(--dsw-radius-md, 8px);
        background: transparent; color: var(--dsw-alias-label-secondary);
        font: inherit; font-size: 14px; line-height: 22px; cursor: pointer;
      }
      .xv-tab:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-label-primary); }
      .xv-tab.active { background: var(--dsw-specific-sidebar-nav-item-active, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-label-primary); font-weight: 500; }
      .xv-tab:focus-visible {
        outline: none;
        box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
      }
      .xv-body {
        min-height: 0; overflow-y: auto;
        padding: 16px 24px 24px;
        display: flex; flex-direction: column; gap: 14px;
      }
      .xv-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .xv-form { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
      .xv-label {
        display: inline-flex; align-items: center; gap: 10px;
        font-size: 12px; line-height: 18px; font-weight: 500;
        color: var(--dsw-alias-label-secondary);
      }
      .xv-input, .xv-textarea, .xv-select {
        box-sizing: border-box; width: 100%;
        border: 0.5px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l2));
        border-radius: var(--dsw-radius-md, 8px);
        background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-label-primary);
        font: inherit; font-size: 14px; line-height: 22px;
      }
      .xv-input, .xv-select { height: 32px; padding: 0 10px; }
      .xv-textarea { min-height: 96px; padding: 8px 10px; resize: vertical; }
      .xv-input::placeholder, .xv-textarea::placeholder {
        color: var(--dsw-alias-label-dimmed, var(--dsw-alias-label-tertiary));
      }
      .xv-input:focus, .xv-textarea:focus, .xv-select:focus {
        outline: none;
        border-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary));
      }
      .xv-select {
        appearance: none; cursor: pointer; padding-right: 32px;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12' fill='none'%3E%3Cpath d='M3 4.5L6 7.5L9 4.5' stroke='%2381858C' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
        background-repeat: no-repeat; background-position: right 12px center; background-size: 12px 12px;
      }
      .xv-select:focus { border-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
      .xv-hint { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
      .xv-grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: end; }
      .xv-grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
      .xv-checks { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; }
      .xv-check {
        display: inline-flex; align-items: center; gap: 8px;
        font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-primary);
        cursor: pointer;
      }
      .xv-check input { accent-color: var(--dsw-alias-brand-primary); }
      .xv-btn {
        box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center;
        gap: 4px; height: 36px; padding: 0 14px;
        border: none; border-radius: var(--dsw-radius-md, 8px);
        font: inherit; font-size: 14px; line-height: 22px; cursor: pointer;
        text-decoration: none;
      }
      .xv-btn.primary {
        background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary));
        color: var(--dsw-alias-label-primary-foreground, var(--dsw-alias-bg-base));
      }
      .xv-btn.primary:hover:not(:disabled) {
        background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-brand-primary));
      }
      .xv-btn.secondary {
        border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2));
        background: transparent; color: var(--dsw-alias-label-primary);
      }
      .xv-btn.secondary:hover:not(:disabled) {
        background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-1));
      }
      .xv-btn.danger {
        height: 28px; padding: 0 10px;
        border-radius: var(--dsw-radius-sm, 6px);
        background: transparent; color: var(--dsw-alias-state-error-primary);
        font-size: 12px; line-height: 18px;
      }
      .xv-btn.danger:hover:not(:disabled) {
        background: var(--dsw-alias-interactive-bg-hover-danger, transparent);
      }
      .xv-btn.sm { height: 28px; padding: 0 10px; border-radius: var(--dsw-radius-sm, 6px); font-size: 12px; line-height: 18px; }
      .xv-btn:disabled { opacity: 0.4; cursor: default; }
      .xv-btn:focus-visible {
        outline: none;
        box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
      }
      .xv-actions { display: flex; align-items: center; gap: 8px; }
      .xv-notice {
        font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary);
        border: 0.5px solid var(--dsw-alias-border-l2);
        border-radius: var(--dsw-radius-md, 8px);
        background: var(--dsw-alias-bg-layer-1);
        padding: 8px 10px; white-space: pre-wrap;
      }
      .xv-error {
        font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-error-primary);
        border: 0.5px solid var(--dsw-alias-state-error-primary);
        border-radius: var(--dsw-radius-md, 8px);
        background: var(--dsw-alias-interactive-bg-hover-danger, transparent);
        padding: 8px 10px; white-space: pre-wrap;
      }
      .xv-empty {
        padding: 32px 0; text-align: center;
        font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-secondary);
      }
      .xv-task {
        display: flex; flex-direction: column; gap: 8px;
        border: 0.5px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2));
        background: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-1));
        border-radius: var(--dsw-radius-xl, 12px);
        padding: 12px 14px;
      }
      .xv-task-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .xv-task-time { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
      .xv-task-prompt { font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-primary); }
      .xv-task-toolbar { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
      .xv-pill {
        font-size: 11px; line-height: 16px; padding: 1px 6px;
        border: 0.5px solid currentColor; border-radius: var(--dsw-radius-xs, 4px);
        color: var(--dsw-alias-state-idle-primary); white-space: nowrap;
      }
      .xv-pill.pending { color: var(--dsw-alias-state-warn-primary); }
      .xv-pill.running { color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
      .xv-pill.succeeded { color: var(--dsw-alias-state-success-primary); }
      .xv-pill.failed { color: var(--dsw-alias-state-error-primary); }
      .xv-mono {
        font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
        font-size: 11px; line-height: 16px; word-break: break-all;
        color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
      }
      .xv-video { width: 100%; max-height: 320px; border-radius: var(--dsw-radius-md, 8px); background: #000; }
      .xv-badge {
        font-size: 11px; line-height: 16px; padding: 1px 6px;
        border: 0.5px solid currentColor; border-radius: var(--dsw-radius-xs, 4px);
      }
      .xv-badge.ok { color: var(--dsw-alias-state-success-primary); }
      .xv-badge.warn { color: var(--dsw-alias-state-warn-primary); }
      .xv-section-title { font-size: 14px; line-height: 22px; font-weight: 500; color: var(--dsw-alias-label-primary); }
      .xv-side {
        display: flex; align-items: center; gap: var(--dsh-sidebar-label-gap, 8px);
        width: 100%; height: 42px; padding: 0 10px; box-sizing: border-box;
        border: none; border-radius: var(--dsw-radius-md, 8px);
        background: transparent; color: var(--dsw-alias-label-primary);
        font: inherit; font-size: 14px; line-height: 22px; cursor: pointer;
        overflow: hidden; white-space: nowrap;
      }
      .xv-side:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-1)); }
      .xv-side:focus-visible {
        outline: none;
        box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
      }
      .xv-side.rail { width: 36px; height: 36px; padding: 0; gap: 0; justify-content: center; }
    `;

    function Style() {
      return h('style', null, CSS);
    }

    const statusClass = (status) => String(status || 'unknown').toLowerCase();

    function Field(props) {
      return h('div', { className: 'xv-field' },
        h('label', { className: 'xv-label' }, props.label),
        props.children);
    }

    function CreateTab({ t, state, onCreated, onOpenSettings }) {
      const [mode, setMode] = React.useState('text');
      const [prompt, setPrompt] = React.useState('');
      const [firstFrame, setFirstFrame] = React.useState('');
      const [lastFrame, setLastFrame] = React.useState('');
      const [duration, setDuration] = React.useState('5');
      const [ratio, setRatio] = React.useState('16:9');
      const [resolution, setResolution] = React.useState('720P');
      const [seed, setSeed] = React.useState('');
      const [promptExtend, setPromptExtend] = React.useState(true);
      const [watermark, setWatermark] = React.useState(false);
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState('');

      const needsFirst = mode === 'first' || mode === 'both';
      const needsLast = mode === 'last' || mode === 'both';

      async function submit() {
        setError('');
        if (!prompt.trim()) { setError(t.requiredPrompt); return; }
        if (needsFirst && !firstFrame.trim()) { setError(t.requiredImage); return; }
        if (needsLast && !lastFrame.trim()) { setError(t.requiredImage); return; }
        setBusy(true);
        try {
          const body = { prompt: prompt.trim(), duration: Number(duration) || 5, resolution, ratio, promptExtend, watermark };
          if (needsFirst) body.firstFrameUrl = firstFrame.trim();
          if (needsLast) body.lastFrameUrl = lastFrame.trim();
          if (seed.trim() !== '') body.seed = Number(seed);
          await api('/xing-video/api/create', { method: 'POST', body: JSON.stringify(body) });
          setPrompt('');
          onCreated?.();
        } catch (e) {
          setError(String(e?.message || e));
        } finally {
          setBusy(false);
        }
      }

      if (!state?.configured) {
        return h('div', { className: 'xv-form' },
          h('div', { className: 'xv-notice' }, t.keyMissing + ' — ' + t.settingsTitle),
          h('div', null, h('button', { className: 'xv-btn primary', onClick: onOpenSettings }, t.goSettings)),
        );
      }

      return h('div', { className: 'xv-form' },
        h(Field, { label: t.prompt }, h('textarea', {
          className: 'xv-textarea', value: prompt, placeholder: t.promptPh,
          onChange: (e) => setPrompt(e.target.value),
        })),
        h(Field, { label: t.mode }, h('select', {
          className: 'xv-select', value: mode, onChange: (e) => setMode(e.target.value),
        },
          h('option', { value: 'text' }, t.modeText),
          h('option', { value: 'first' }, t.modeFirst),
          h('option', { value: 'last' }, t.modeLast),
          h('option', { value: 'both' }, t.modeBoth),
        )),
        needsFirst ? h(Field, { label: t.firstFrame }, h('input', {
          className: 'xv-input', value: firstFrame, placeholder: 'https://…',
          onChange: (e) => setFirstFrame(e.target.value),
        })) : null,
        needsLast ? h(Field, { label: t.lastFrame }, h('input', {
          className: 'xv-input', value: lastFrame, placeholder: 'https://…',
          onChange: (e) => setLastFrame(e.target.value),
        })) : null,
        (needsFirst || needsLast) ? h('div', { className: 'xv-hint' }, t.imageHint) : null,
        needsLast ? h('div', { className: 'xv-hint' }, t.lastFrameRisk) : null,
        h('div', { className: 'xv-grid3' },
          h(Field, { label: t.duration }, h('input', {
            className: 'xv-input', type: 'number', min: 5, max: 15, step: 1, value: duration,
            onChange: (e) => setDuration(e.target.value),
          })),
          h(Field, { label: t.ratio }, h('select', {
            className: 'xv-select', value: ratio, onChange: (e) => setRatio(e.target.value),
          }, ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'].map((r) => h('option', { key: r, value: r }, r)))),
          h(Field, { label: t.resolution }, h('select', {
            className: 'xv-select', value: resolution, onChange: (e) => setResolution(e.target.value),
          }, ['720P', '480P'].map((r) => h('option', { key: r, value: r }, r)))),
        ),
        h('div', { className: 'xv-grid2' },
          h(Field, { label: t.seed }, h('input', {
            className: 'xv-input', type: 'number', value: seed, placeholder: t.seedHint,
            onChange: (e) => setSeed(e.target.value),
          })),
          h('div', { className: 'xv-checks' },
            h('label', { className: 'xv-check' }, h('input', {
              type: 'checkbox', checked: promptExtend, onChange: (e) => setPromptExtend(e.target.checked),
            }), t.promptExtend),
            h('label', { className: 'xv-check' }, h('input', {
              type: 'checkbox', checked: watermark, onChange: (e) => setWatermark(e.target.checked),
            }), t.watermark),
          ),
        ),
        error ? h('div', { className: 'xv-error' }, error) : null,
        h('div', { className: 'xv-actions' },
          h('button', { className: 'xv-btn primary', disabled: busy, onClick: submit }, busy ? t.creating : t.create)),
      );
    }

    function TaskCard({ t, task, onRefresh, onDownload, onRemove }) {
      const [expanded, setExpanded] = React.useState(false);
      const [busy, setBusy] = React.useState(false);
      const [copied, setCopied] = React.useState(false);
      const [error, setError] = React.useState('');

      async function run(fn) {
        setBusy(true); setError('');
        try { await fn(); } catch (e) { setError(String(e?.message || e)); } finally { setBusy(false); }
      }

      const when = task.createdAt ? new Date(task.createdAt).toLocaleString() : '';
      const canDownload = task.status === 'SUCCEEDED';

      return h('div', { className: 'xv-task' },
        h('div', { className: 'xv-task-head' },
          h('span', { className: `xv-pill ${statusClass(task.status)}` }, statusLabel(t, task.status)),
          h('span', { className: 'xv-task-time' }, when),
          h('span', { className: 'xv-mono', style: { marginLeft: 'auto' } }, task.id.slice(0, 10)),
        ),
        h('div', { className: 'xv-task-prompt' }, task.prompt),
        h('div', { className: 'xv-hint' },
          `${task.parameters?.duration ?? 5}s · ${task.parameters?.resolution || '720P'} · ${task.parameters?.ratio || 'adaptive'}`,
          task.usage ? ` · ${task.usage.output_width}×${task.usage.output_height} · ${task.usage.fps}fps` : '',
        ),
        task.message ? h('div', { className: 'xv-error' }, task.message) : null,
        error ? h('div', { className: 'xv-error' }, error) : null,
        h('div', { className: 'xv-actions', style: { flexWrap: 'wrap' } },
          h('button', { className: 'xv-btn secondary sm', disabled: busy, onClick: () => run(() => onRefresh(task.id)) }, busy ? '…' : t.refresh),
          canDownload ? h('button', {
            className: 'xv-btn secondary sm',
            onClick: () => run(async () => {
              if (!task.localFile) await onDownload(task.id);
              setExpanded(true);
            }),
          }, expanded ? t.hide : t.preview) : null,
          canDownload && task.localFile ? h('a', {
            className: 'xv-btn secondary sm',
            href: `/xing-video/media/${encodeURIComponent(task.id)}?download=1`,
          }, t.download) : null,
          canDownload ? h('button', {
            className: 'xv-btn secondary sm',
            onClick: () => run(async () => {
              await navigator.clipboard.writeText(task.videoUrl || '');
              setCopied(true); setTimeout(() => setCopied(false), 1500);
            }),
          }, copied ? t.copied : t.copy) : null,
          h('button', { className: 'xv-btn danger', disabled: busy, onClick: () => run(() => onRemove(task.id)) }, t.remove),
        ),
        expanded && task.localFile ? h('video', {
          className: 'xv-video', controls: true, src: `/xing-video/media/${encodeURIComponent(task.id)}`,
        }) : null,
        task.videoUrl ? h('div', { className: 'xv-mono' }, task.videoUrl) : null,
      );
    }

    function TasksTab({ t, state, reload }) {
      const [error, setError] = React.useState('');
      const tasks = state?.tasks || [];
      const active = tasks.some((x) => x.status === 'PENDING' || x.status === 'RUNNING');

      React.useEffect(() => {
        if (!active) return undefined;
        const timer = setInterval(() => {
          api('/xing-video/api/refresh', { method: 'POST', body: JSON.stringify({ all: true }) })
            .then(() => reload())
            .catch(() => {});
        }, 4000);
        return () => clearInterval(timer);
      }, [active, reload]);

      async function refreshOne(id) {
        await api('/xing-video/api/refresh', { method: 'POST', body: JSON.stringify({ taskId: id }) });
        await reload();
      }
      async function download(id) {
        await api('/xing-video/api/download', { method: 'POST', body: JSON.stringify({ taskId: id }) });
        await reload();
      }
      async function refreshAll() {
        setError('');
        try {
          await api('/xing-video/api/refresh', { method: 'POST', body: JSON.stringify({ all: true }) });
          await reload();
        } catch (e) {
          setError(String(e?.message || e));
        }
      }
      async function remove(id) {
        await api('/xing-video/api/delete', { method: 'POST', body: JSON.stringify({ taskId: id }) });
        await reload();
      }

      const header = h('div', { className: 'xv-task-toolbar' },
        h('button', { className: 'xv-btn secondary sm', onClick: refreshAll }, t.refreshAll));

      if (!tasks.length) {
        return h('div', null, header, h('div', { className: 'xv-empty' }, t.empty));
      }
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        header,
        error ? h('div', { className: 'xv-error' }, error) : null,
        tasks.map((task) => h(TaskCard, {
          key: task.id, t, task,
          onRefresh: async (id) => { try { await refreshOne(id); } catch (e) { setError(String(e)); } },
          onDownload: async (id) => { try { await download(id); } catch (e) { setError(String(e)); } },
          onRemove: remove,
        })),
      );
    }

    function SettingsTab({ t, state, reload }) {
      const [key, setKey] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [notice, setNotice] = React.useState('');
      const [error, setError] = React.useState('');

      async function save() {
        if (!key.trim()) return;
        setBusy(true); setError(''); setNotice('');
        try {
          await api('/xing-video/api/key', { method: 'POST', body: JSON.stringify({ key: key.trim() }) });
          setKey('');
          setNotice(t.keySaved);
          await reload();
        } catch (e) { setError(String(e?.message || e)); } finally { setBusy(false); }
      }
      async function clear() {
        setBusy(true); setError(''); setNotice('');
        try {
          await api('/xing-video/api/key', { method: 'DELETE' });
          setNotice(t.keyCleared);
          await reload();
        } catch (e) { setError(String(e?.message || e)); } finally { setBusy(false); }
      }

      return h('div', { className: 'xv-form' },
        h('div', { className: 'xv-actions' },
          h('span', { className: 'xv-section-title' }, t.settingsTitle),
          h('span', { className: `xv-badge ${state?.configured ? 'ok' : 'warn'}` }, state?.configured ? t.keyConfigured : t.keyMissing),
        ),
        h('div', { className: 'xv-hint' }, t.keyOnlyHint),
        h(Field, { label: 'API Key' }, h('input', {
          className: 'xv-input', type: 'password', value: key, placeholder: t.keyPlaceholder,
          autoComplete: 'off', onChange: (e) => setKey(e.target.value),
        })),
        h('div', { className: 'xv-actions' },
          h('button', { className: 'xv-btn primary', disabled: busy, onClick: save }, busy ? '…' : t.saveKey),
          h('button', { className: 'xv-btn secondary', disabled: busy, onClick: clear }, t.clearKey),
        ),
        notice ? h('div', { className: 'xv-notice' }, notice) : null,
        error ? h('div', { className: 'xv-error' }, error) : null,
      );
    }

    function Panel({ ctx, t = DICT.zh }) {
      const L = labels(t);
      const open = usePanelOpen();
      const [tab, setTab] = React.useState('create');
      const [state, setState] = React.useState(null);
      const [error, setError] = React.useState('');
      const boxRef = React.useRef(null);

      const reload = React.useCallback(async () => {
        try {
          const next = await api('/xing-video/api/state');
          setState(next);
          setError('');
        } catch (e) {
          setError(String(e?.message || e));
        }
      }, []);

      React.useEffect(() => {
        if (!open) return undefined;
        reload();
        boxRef.current?.focus();
        const onKey = (event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          setPanelOpen(false);
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
      }, [open, reload]);

      // First run: land on the key form instead of an empty create form.
      React.useEffect(() => {
        if (open && state && state.configured === false) setTab('settings');
      }, [open, state?.configured]);

      if (!open) return null;
      return h(Fragment, null,
        h(Style),
        h('div', {
          className: 'xv-backdrop',
          onMouseDown: (event) => { if (event.target === event.currentTarget) setPanelOpen(false); },
        }, h('div', {
          ref: boxRef, tabIndex: -1, className: 'xv-panel',
          role: 'dialog', 'aria-modal': 'true', 'aria-label': L.title,
        },
          h('div', { className: 'xv-header' },
            h('div', { className: 'xv-header-main' },
              h('div', { className: 'xv-title' }, L.title),
              h('div', { className: 'xv-subtitle' }, L.subtitle),
            ),
            h('button', { className: 'xv-close', onClick: () => setPanelOpen(false), 'aria-label': L.close }, '×'),
          ),
          h('div', { className: 'xv-tabs' },
            ['create', 'tasks', 'settings'].map((id) => h('button', {
              key: id,
              className: `xv-tab${tab === id ? ' active' : ''}`,
              onClick: () => { setTab(id); if (id === 'tasks') reload(); },
            }, id === 'create' ? L.tabCreate : id === 'tasks' ? `${L.tabTasks}${state?.tasks?.length ? ` (${state.tasks.length})` : ''}` : L.tabSettings)),
          ),
          h('div', { className: 'xv-body' },
            error ? h('div', { className: 'xv-error' }, error) : null,
            tab === 'create' ? h(CreateTab, {
              t: L, state,
              onCreated: async () => { await reload(); setTab('tasks'); },
              onOpenSettings: () => setTab('settings'),
            }) : null,
            tab === 'tasks' ? h(TasksTab, { t: L, state, reload }) : null,
            tab === 'settings' ? h(SettingsTab, { t: L, state, reload }) : null,
          ),
        )),
      );
    }

    function SidebarButton({ t = DICT.zh, wide }) {
      const L = labels(t);
      return h(Fragment, null,
        h(Style),
        h('button', {
          type: 'button',
          className: `xv-side${wide ? '' : ' rail'}`,
          title: L.open,
          'aria-label': L.open,
          onClick: () => setPanelOpen(true),
        },
          h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8 },
            h('rect', { x: 3, y: 5, width: 18, height: 14, rx: 3 }),
            h('path', { d: 'M10 9.5v5l4.5-2.5z', fill: 'currentColor', stroke: 'none' }),
          ),
          wide ? h('span', null, L.open) : null,
        ),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: DICT.zh, en: DICT.en }), 'xing-video: dictionaries');

        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action', id: 'xing-video', order: 10, locale: NS,
        }, (props) => h(SidebarButton, props)));

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'xing-video-panel', locale: NS,
        }, (props) => h(Panel, { ...props, ctx })));
      },
    };
  },
});
