export interface DashboardRenderOptions {
  backendTargetUrl: string;
  backendPort: number;
  comm100PreviewHost: string;
  eventsDbLabel: string;
}

export function renderOutlookDashboard(opts: DashboardRenderOptions): string {
  const backendUrlAttr = opts.backendTargetUrl.replace(/"/g, "&quot;");
  const backendHost = (() => {
    try {
      return new URL(opts.backendTargetUrl).host;
    } catch {
      return opts.backendTargetUrl;
    }
  })();
  const expressLabel = `Express :${opts.backendPort}`;
  const safeComm100Host = opts.comm100PreviewHost.replace(/</g, "&lt;");
  const safeEventsDbLabel = opts.eventsDbLabel.replace(/</g, "&lt;");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>IT Service Desk — Comm100 Operations</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    :root {
      --topbar-height: 48px;
      --activity-strip-height: 0px;
      --shell-offset: calc(var(--topbar-height) + var(--activity-strip-height));

      --surface-canvas: #f4f5f7;
      --surface-base: #ffffff;
      --surface-raised: #ffffff;
      --surface-muted: #f8f9fa;
      --surface-hover: #f1f3f5;
      --surface-selected: #e8f0fe;
      --surface-subtle: #f9fafb;

      --text-primary: #1e293b;
      --text-secondary: #475569;
      --text-muted: #596779;
      --text-disabled: #94a3b8;
      --text-on-accent: #ffffff;

      --border-subtle: #f1f5f9;
      --border-default: #e2e8f0;
      --border-strong: #7e8999;
      --border-focus: #2563eb;

      --intent-primary: #2563eb;
      --intent-primary-hover: #1d4ed8;
      --intent-primary-solid: #2563eb;
      --intent-primary-solid-hover: #1d4ed8;
      --intent-primary-subtle: #eff6ff;

      --intent-success: #0369a1;
      --intent-success-subtle: #f0f9ff;
      --intent-success-border: #bae6fd;

      --intent-warning: #b45309;
      --intent-warning-subtle: #fffbeb;
      --intent-danger: #b91c1c;
      --intent-danger-subtle: #fef2f2;
      --intent-neutral: #475569;
      --intent-neutral-subtle: #f8fafc;

      --space-1: 4px;
      --space-2: 8px;
      --space-3: 12px;
      --space-4: 16px;
      --space-5: 20px;
      --space-6: 24px;

      --radius-xs: 2px;
      --radius-sm: 4px;
      --radius-md: 6px;
      --radius-capsule: 9999px;

      --control-height-sm: 26px;
      --control-height-md: 32px;
      --control-height-lg: 38px;
      --row-height-header: 32px;
      --row-height-stream-compact: 44px;
      --row-height-stream-relaxed: 56px;

      --font-sans: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }

    [data-theme="dark"] {
      --surface-canvas: #0f172a;
      --surface-base: #1e293b;
      --surface-raised: #1e293b;
      --surface-muted: #0f172a;
      --surface-hover: #334155;
      --surface-selected: rgba(96, 165, 250, 0.12);
      --surface-subtle: #1e293b;

      --text-primary: #f8fafc;
      --text-secondary: #cbd5e1;
      --text-muted: #94a3b8;
      --text-disabled: #64748b;
      --text-on-accent: #ffffff;

      --border-subtle: #334155;
      --border-default: #475569;
      --border-strong: #7d8da1;
      --border-focus: #60a5fa;

      --intent-primary: #60a5fa;
      --intent-primary-hover: #93c5fd;
      --intent-primary-solid: #2563eb;
      --intent-primary-solid-hover: #1d4ed8;
      --intent-primary-subtle: rgba(96, 165, 250, 0.12);

      --intent-success: #38bdf8;
      --intent-success-subtle: rgba(56, 189, 248, 0.10);
      --intent-success-border: rgba(56, 189, 248, 0.35);

      --intent-warning: #fbbf24;
      --intent-warning-subtle: rgba(251, 191, 36, 0.10);
      --intent-danger: #f87171;
      --intent-danger-subtle: rgba(248, 113, 113, 0.10);
      --intent-neutral: #94a3b8;
      --intent-neutral-subtle: rgba(148, 163, 184, 0.15);
    }

    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    html, body {
      width: 100%;
      height: 100%;
      margin: 0;
      overflow: hidden;
      font-family: var(--font-sans);
      font-size: 12px;
      line-height: 1.4;
      background: var(--surface-canvas);
      color: var(--text-primary);
      -webkit-font-smoothing: antialiased;
    }

    input, button, select, textarea {
      font-family: inherit;
      font-size: 12px;
      color: inherit;
    }

    .tabular {
      font-variant-numeric: tabular-nums;
    }

    :focus-visible {
      outline: 2px solid var(--border-focus);
      outline-offset: -2px;
    }

    /* Hard Viewport Gate (< 900x600) */
    .viewport-gate {
      display: none;
      width: 100%;
      height: 100%;
      align-items: center;
      justify-content: center;
      background: var(--surface-canvas);
      padding: var(--space-6);
    }
    .viewport-gate.active {
      display: flex;
    }
    .viewport-gate-box {
      max-width: 420px;
      background: var(--surface-base);
      border: 1px solid var(--border-default);
      border-radius: var(--radius-md);
      padding: var(--space-6);
      text-align: center;
    }
    .viewport-gate-title {
      font-size: 16px;
      font-weight: 700;
      color: var(--text-primary);
      margin-bottom: var(--space-2);
    }
    .viewport-gate-copy {
      font-size: 12px;
      color: var(--text-secondary);
      margin-bottom: var(--space-3);
    }
    .viewport-gate-dims {
      display: inline-block;
      padding: 4px 10px;
      background: var(--surface-muted);
      border: 1px solid var(--border-default);
      border-radius: var(--radius-sm);
      font-size: 12px;
      font-weight: 600;
      color: var(--text-primary);
    }

    /* App Shell */
    .app-shell {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .app-shell.hidden {
      display: none;
    }

    /* Global Top Bar (48px) */
    .global-bar {
      height: var(--topbar-height);
      min-height: var(--topbar-height);
      background: var(--surface-base);
      border-bottom: 1px solid var(--border-default);
      padding: 0 var(--space-4);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      position: relative;
      z-index: 15;
    }
    .global-bar-left {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
    }
    .brand-mark {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      color: var(--text-primary);
    }
    .brand-icon {
      color: var(--intent-primary);
      display: flex;
      align-items: center;
    }
    .brand-name {
      font-size: 13px;
      font-weight: 700;
      letter-spacing: -0.2px;
      white-space: nowrap;
    }
    .version-badge {
      font-size: 10px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: var(--radius-xs);
      background: var(--intent-neutral-subtle);
      border: 1px solid var(--border-default);
      color: var(--text-muted);
    }

    .global-search-wrap {
      flex: 0 1 380px;
      min-width: 180px;
      position: relative;
      display: flex;
      align-items: center;
    }
    .global-search-icon {
      position: absolute;
      left: 10px;
      color: var(--text-muted);
      pointer-events: none;
      display: flex;
    }
    .global-search-input {
      width: 100%;
      height: var(--control-height-md);
      padding: 0 28px 0 30px;
      background: var(--surface-base);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      color: var(--text-primary);
      font-size: 12px;
    }
    .global-search-input::placeholder {
      color: var(--text-muted);
    }
    .global-search-kbd {
      position: absolute;
      right: 8px;
      font-size: 10px;
      font-weight: 600;
      color: var(--text-muted);
      border: 1px solid var(--border-default);
      border-radius: var(--radius-xs);
      padding: 0 4px;
      line-height: 16px;
      pointer-events: none;
    }

    .global-bar-right {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      flex-shrink: 0;
    }
    .status-chip {
      height: 22px;
      padding: 0 8px;
      border-radius: var(--radius-capsule);
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: var(--intent-success-subtle);
      color: var(--intent-success);
      border: 1px solid var(--intent-success-border);
    }

    /* Icon Buttons & Shared Primitives */
    .icon-btn {
      width: 28px;
      height: 28px;
      border-radius: var(--radius-sm);
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
      flex-shrink: 0;
    }
    .icon-btn:hover:not(:disabled) {
      background: var(--surface-hover);
      color: var(--text-primary);
    }
    .icon-btn:disabled {
      color: var(--text-disabled);
      cursor: not-allowed;
    }
    .icon-btn.bordered {
      border-color: var(--border-default);
      background: var(--surface-base);
    }

    .btn {
      height: var(--control-height-md);
      padding: 0 var(--space-3);
      border-radius: var(--radius-sm);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      border: 1px solid transparent;
      transition: background-color 120ms ease, border-color 120ms ease;
      white-space: nowrap;
    }
    .btn-sm {
      height: var(--control-height-sm);
      padding: 0 10px;
    }
    .btn-primary {
      background: var(--intent-primary-solid);
      color: var(--text-on-accent);
    }
    .btn-primary:hover:not(:disabled) {
      background: var(--intent-primary-solid-hover);
    }
    .btn-secondary {
      background: var(--surface-base);
      color: var(--text-primary);
      border-color: var(--border-strong);
    }
    .btn-secondary:hover:not(:disabled) {
      background: var(--surface-hover);
    }
    .btn-ghost {
      background: transparent;
      color: var(--text-secondary);
    }
    .btn-ghost:hover:not(:disabled) {
      background: var(--surface-hover);
      color: var(--text-primary);
    }
    .btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    /* Three-Panel Workspace */
    .workspace {
      flex: 1;
      min-height: 0;
      display: flex;
      width: 100%;
      overflow: hidden;
      position: relative;
    }

    /* Panel 1: Left Queues & Verdicts Sidebar */
    .nav-compact-spacer {
      display: none;
      width: 56px;
      min-width: 56px;
      flex-shrink: 0;
    }
    .nav-compact-spacer.active {
      display: block;
    }
    .p1-drawer-backdrop {
      display: none;
      position: fixed;
      top: var(--shell-offset);
      left: 0;
      right: 0;
      bottom: 0;
      background: transparent;
      z-index: 890;
    }
    .p1-drawer-backdrop.open {
      display: block;
    }

    .panel-1 {
      width: 220px;
      flex-shrink: 0;
      background: var(--surface-muted);
      border-right: 1px solid var(--border-default);
      display: flex;
      flex-direction: column;
      min-height: 0;
      position: relative;
      transition: width 150ms cubic-bezier(0.4, 0, 0.2, 1);
      z-index: 0;
    }
    .panel-1.p1-collapsed {
      width: 56px;
    }
    .panel-1.nav-compact {
      position: fixed;
      top: var(--shell-offset);
      left: 0;
      bottom: 0;
      z-index: 850;
    }
    .panel-1.nav-compact.p1-collapsed {
      width: 56px;
    }
    .panel-1.nav-compact.drawer-open {
      width: 220px;
      z-index: 900;
      box-shadow: 6px 0 28px rgba(0, 0, 0, 0.22);
    }

    .p1-scroll {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: var(--space-2) 0;
    }
    .p1-section-label {
      padding: 10px 14px 4px 14px;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
      white-space: nowrap;
      overflow: hidden;
    }
    .panel-1.p1-collapsed:not(.drawer-open) .p1-section-label {
      display: none;
    }

    .nav-row {
      width: 100%;
      height: 34px;
      padding: 0 12px 0 9px;
      border: none;
      border-left: 3px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      cursor: pointer;
      text-align: left;
      transition: background-color 120ms ease, color 120ms ease;
    }
    .nav-row:hover {
      background: var(--surface-hover);
      color: var(--text-primary);
    }
    .nav-row[aria-selected="true"] {
      background: var(--surface-selected);
      border-left-color: var(--intent-primary);
      color: var(--intent-primary);
      font-weight: 600;
    }
    .nav-row-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .nav-icon {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .nav-label {
      font-size: 13px;
      line-height: 16px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .nav-count {
      font-size: 11px;
      line-height: 16px;
      font-weight: 600;
      color: var(--text-muted);
      flex-shrink: 0;
    }
    .nav-row[aria-selected="true"] .nav-count {
      color: var(--intent-primary);
    }
    .panel-1.p1-collapsed:not(.drawer-open) .nav-row {
      justify-content: center;
      padding: 0;
    }
    .panel-1.p1-collapsed:not(.drawer-open) .nav-label,
    .panel-1.p1-collapsed:not(.drawer-open) .nav-count {
      display: none;
    }

    /* Overlay Splitters */
    .splitter {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 5px;
      cursor: col-resize;
      z-index: 5;
      background: transparent;
    }
    .splitter:hover, .splitter.dragging {
      background: var(--intent-primary-subtle);
    }

    /* Panel 2: Master Chat List */
    .panel-2 {
      width: 380px;
      min-width: 340px;
      flex-shrink: 0;
      background: var(--surface-base);
      border-right: 1px solid var(--border-default);
      display: flex;
      flex-direction: column;
      min-height: 0;
      position: relative;
      z-index: 0;
    }
    .p2-header {
      height: 36px;
      min-height: 36px;
      padding: 0 var(--space-3);
      border-bottom: 1px solid var(--border-default);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
      background: var(--surface-base);
    }
    .p2-title-group {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
    }
    .p2-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .p2-count {
      font-size: 11px;
      font-weight: 600;
      color: var(--text-muted);
    }
    .p2-actions {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }

    .p2-search-row {
      height: 38px;
      min-height: 38px;
      padding: 0 var(--space-3);
      background: var(--surface-muted);
      border-bottom: 1px solid var(--border-default);
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }
    .p2-search-wrap {
      flex: 1;
      min-width: 0;
      position: relative;
      display: flex;
      align-items: center;
    }
    .p2-search-icon {
      position: absolute;
      left: 8px;
      color: var(--text-muted);
      pointer-events: none;
      display: flex;
    }
    .p2-search-input {
      width: 100%;
      height: var(--control-height-sm);
      padding: 0 8px 0 26px;
      background: var(--surface-base);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      font-size: 12px;
      color: var(--text-primary);
    }
    .p2-search-input::placeholder {
      color: var(--text-muted);
    }
    .p2-dept-select {
      height: var(--control-height-sm);
      padding: 0 6px;
      background: var(--surface-base);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      font-size: 12px;
      color: var(--text-primary);
      max-width: 130px;
    }

    .p2-chip-bar {
      height: 28px;
      min-height: 28px;
      padding: 0 var(--space-3);
      background: var(--surface-muted);
      border-bottom: 1px solid var(--border-default);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-1);
      overflow-x: auto;
    }
    .p2-chips-group {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .filter-chip {
      height: 20px;
      padding: 0 8px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-default);
      background: var(--surface-base);
      color: var(--text-secondary);
      font-size: 10px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
    }
    .filter-chip:hover {
      background: var(--surface-hover);
    }
    .filter-chip[aria-pressed="true"] {
      background: var(--intent-primary-subtle);
      color: var(--intent-primary);
      border-color: var(--intent-primary);
    }
    .reset-link {
      background: transparent;
      border: none;
      font-size: 10px;
      font-weight: 600;
      color: var(--intent-primary);
      cursor: pointer;
      padding: 2px 4px;
      white-space: nowrap;
    }

    .p2-stream {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
    }

    /* Two-line stream row (44px compact / 56px relaxed) */
    .stream-row {
      width: 100%;
      height: var(--row-height-stream-compact);
      padding: 6px 12px 6px 9px;
      border: none;
      border-left: 3px solid transparent;
      border-bottom: 1px solid var(--border-default);
      background: var(--surface-base);
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      cursor: pointer;
      text-align: left;
      transition: background-color 120ms ease;
    }
    .stream-row:hover {
      background: var(--surface-hover);
    }
    .stream-row[aria-selected="true"] {
      background: var(--surface-selected);
      border-left-color: var(--intent-primary);
    }
    .stream-line-1 {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
    }
    .stream-title {
      font-size: 13px;
      line-height: 16px;
      font-weight: 600;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    .stream-time {
      font-size: 10px;
      line-height: 16px;
      color: var(--text-muted);
      flex-shrink: 0;
    }
    .stream-line-2 {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
    }
    .stream-meta {
      font-size: 11px;
      line-height: 16px;
      color: var(--text-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    .stream-badges {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }

    /* Badges (max 16px in compact stream rows) */
    .badge {
      display: inline-flex;
      align-items: center;
      height: 16px;
      padding: 0 5px;
      border-radius: var(--radius-xs);
      font-size: 10px;
      line-height: 16px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      white-space: nowrap;
    }
    .badge-success {
      background: var(--intent-success-subtle);
      color: var(--intent-success);
      border: 1px solid var(--intent-success-border);
    }
    .badge-warning {
      background: var(--intent-warning-subtle);
      color: var(--intent-warning);
      border: 1px solid var(--border-default);
    }
    .badge-danger {
      background: var(--intent-danger-subtle);
      color: var(--intent-danger);
      border: 1px solid var(--border-default);
    }
    .badge-neutral {
      background: var(--intent-neutral-subtle);
      color: var(--intent-neutral);
      border: 1px solid var(--border-default);
    }

    /* Panel 3: Detail */
    .panel-3 {
      flex: 1;
      min-width: 480px;
      background: var(--surface-canvas);
      display: flex;
      flex-direction: column;
      min-height: 0;
      overflow: hidden;
    }
    .p3-toolbar {
      height: 40px;
      min-height: 40px;
      padding: 0 var(--space-4);
      background: var(--surface-base);
      border-bottom: 1px solid var(--border-default);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
    }
    .p3-toolbar-left {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
    }
    .p3-doc-title {
      font-size: 16px;
      font-weight: 600;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    .p3-toolbar-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    .p3-tabs {
      height: 34px;
      min-height: 34px;
      padding: 0 var(--space-4);
      background: var(--surface-base);
      border-bottom: 1px solid var(--border-default);
      display: flex;
      align-items: stretch;
      gap: var(--space-4);
    }
    .p3-tab {
      border: none;
      border-bottom: 2px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      padding: 0 2px;
      display: inline-flex;
      align-items: center;
    }
    .p3-tab:hover {
      color: var(--text-primary);
    }
    .p3-tab[aria-selected="true"] {
      color: var(--intent-primary);
      border-bottom-color: var(--intent-primary);
      font-weight: 600;
    }

    .p3-body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: var(--space-4);
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }

    /* Flat Sections (1px border, 6px radius, 16px padding, no nested card stacks) */
    .flat-section {
      background: var(--surface-base);
      border: 1px solid var(--border-default);
      border-radius: var(--radius-md);
      padding: var(--space-4);
    }
    .section-heading-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
      margin-bottom: var(--space-3);
    }
    .section-heading {
      font-size: 14px;
      font-weight: 600;
      color: var(--text-primary);
    }

    .kv-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 16px;
    }
    @media (max-width: 1100px) {
      .kv-grid {
        grid-template-columns: 1fr;
      }
    }
    .kv-item {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 6px 8px;
      background: var(--surface-subtle);
      border-radius: var(--radius-sm);
      min-width: 0;
    }
    .kv-label {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
    }
    .kv-value-row {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .kv-value {
      font-size: 12px;
      color: var(--text-primary);
      word-break: break-word;
    }

    .callout {
      margin-top: var(--space-3);
      padding: var(--space-3);
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-default);
      background: var(--surface-subtle);
      font-size: 12px;
      color: var(--text-primary);
    }

    .case-controls {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin-top: var(--space-3);
      padding-top: var(--space-3);
      border-top: 1px solid var(--border-subtle);
      flex-wrap: wrap;
    }
    .case-note-input {
      flex: 1;
      min-width: 200px;
      height: var(--control-height-md);
      padding: 0 10px;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      background: var(--surface-base);
      color: var(--text-primary);
    }

    .data-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .data-table th, .data-table td {
      padding: 6px 10px;
      line-height: 16px;
      text-align: left;
      border-bottom: 1px solid var(--border-default);
      color: var(--text-primary);
      vertical-align: top;
    }
    .data-table th {
      height: var(--row-height-header);
      background: var(--surface-muted);
      color: var(--text-muted);
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .transcript-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .transcript-line {
      padding: 6px 8px;
      border-bottom: 1px solid var(--border-subtle);
      font-size: 12px;
      line-height: 1.4;
      color: var(--text-primary);
      white-space: pre-wrap;
    }

    /* Expandable 44px disclosure header */
    .disclosure-btn {
      width: 100%;
      min-height: 44px;
      padding: 0 var(--space-4);
      background: var(--surface-base);
      border: none;
      border-bottom: 1px solid var(--border-default);
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
      font-size: 14px;
      font-weight: 600;
      color: var(--text-primary);
    }
    .disclosure-btn:hover {
      background: var(--surface-hover);
    }
    .disclosure-body {
      padding: var(--space-4);
    }

    /* Code/payload viewer (grows vertically inside pane, horizontal scroll allowed) */
    .payload-pre {
      background: var(--surface-subtle);
      border: 1px solid var(--border-default);
      border-radius: var(--radius-sm);
      padding: var(--space-3);
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      line-height: 1.45;
      color: var(--text-primary);
      overflow-x: auto;
      white-space: pre;
    }

    .pipeline-grid {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 8px;
    }
    @media (max-width: 1200px) {
      .pipeline-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    .pipeline-step {
      padding: 8px 10px;
      border: 1px solid var(--border-default);
      border-radius: var(--radius-sm);
      background: var(--surface-subtle);
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .pipeline-step.done {
      border-color: var(--intent-success-border);
      background: var(--intent-success-subtle);
    }
    .pipeline-step-num {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
    }
    .pipeline-step-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-primary);
    }
    .pipeline-step-sub {
      font-size: 11px;
      color: var(--text-secondary);
      word-break: break-word;
    }
    .ai-summary-box {
      background: var(--intent-primary-subtle);
      border: 1px solid var(--border-default);
      border-left: 3px solid var(--intent-primary);
      border-radius: var(--radius-sm);
      padding: var(--space-3);
      font-size: 12px;
      line-height: 1.5;
      color: var(--text-primary);
      white-space: pre-wrap;
      word-break: break-word;
    }
    .copy-pill {
      height: 22px;
      padding: 0 8px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-default);
      background: var(--surface-base);
      color: var(--text-secondary);
      font-size: 11px;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .copy-pill:hover {
      background: var(--surface-hover);
      color: var(--text-primary);
      border-color: var(--border-strong);
    }

    .empty-state {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: var(--space-6);
      color: var(--text-muted);
      gap: var(--space-2);
    }
    .empty-state-title {
      font-size: 14px;
      font-weight: 600;
      color: var(--text-primary);
    }

    /* Toast (z-970) */
    .toast-region {
      position: fixed;
      bottom: var(--space-4);
      right: var(--space-4);
      z-index: 970;
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      pointer-events: none;
    }
    .toast {
      pointer-events: auto;
      background: var(--surface-raised);
      border: 1px solid var(--border-strong);
      border-left: 3px solid var(--intent-primary);
      border-radius: var(--radius-sm);
      padding: 8px 12px;
      font-size: 12px;
      font-weight: 500;
      color: var(--text-primary);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
    }

    /* Coarse pointer 44px touch targets (Section 18) */
    @media (pointer: coarse) {
      .nav-row { height: 44px; }
      .p2-header { height: 44px; min-height: 44px; }
      .p2-search-row { height: 44px; min-height: 44px; }
      .p2-chip-bar { height: 44px; min-height: 44px; gap: 6px; }
      .p3-toolbar { height: 44px; min-height: 44px; }
      .icon-btn { width: 44px; height: 44px; }
      .filter-chip { min-height: 44px; padding: 0 12px; }
    }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        transition-duration: 0ms !important;
      }
    }

    /* Embedded Simulate Chats (Playwright) Workspace */
    .sim-workspace {
      flex: 1;
      min-width: 0;
      display: none;
      flex-direction: column;
      background: var(--surface-base);
      overflow-y: auto;
    }
    .sim-header {
      min-height: 48px;
      padding: 10px 20px;
      border-bottom: 1px solid var(--border-default);
      background: var(--surface-subtle);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .sim-title-row {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .sim-title {
      font-size: 16px;
      font-weight: 600;
      color: var(--text-primary);
    }
    .sim-header-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .sim-body {
      padding: 18px 20px 28px;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .sim-card {
      border: 1px solid var(--border-default);
      border-radius: var(--radius-md);
      background: var(--surface-raised);
      padding: 16px;
    }
    .sim-card-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--text-primary);
      margin-bottom: 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .sim-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 12px;
      align-items: end;
    }
    .sim-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .sim-field label {
      font-size: 11px;
      font-weight: 600;
      color: var(--text-muted);
    }
    .sim-input, .sim-select {
      height: var(--control-height-md);
      padding: 0 10px;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      background: var(--surface-base);
      color: var(--text-primary);
      font-size: 13px;
    }
    .sim-checks {
      display: flex;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
      margin-top: 12px;
      padding-top: 10px;
      border-top: 1px solid var(--border-subtle);
      font-size: 12px;
      color: var(--text-secondary);
    }
    .sim-check {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
    }
    .sim-actions {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      margin-top: 14px;
    }
    .btn-primary {
      background: var(--intent-primary);
      color: #ffffff;
      border-color: var(--intent-primary);
    }
    .btn-primary:hover:not(:disabled) {
      filter: brightness(0.94);
    }
    .btn-danger {
      background: #dc2626;
      color: #ffffff;
      border-color: #dc2626;
    }
    .sim-video-wrap {
      margin-top: 10px;
      border: 1px solid var(--border-default);
      border-radius: var(--radius-sm);
      padding: 10px;
      background: var(--surface-subtle);
    }
  </style>
</head>
<body>

  <!-- Hard Viewport Gate (< 900x600) -->
  <div id="viewportGate" class="viewport-gate" role="alert" aria-live="polite">
    <div class="viewport-gate-box">
      <div class="viewport-gate-title">IT Service Desk requires a larger screen</div>
      <p class="viewport-gate-copy">
        Maximize this window or move it to a display that meets the minimum 900 × 600 workspace size.
      </p>
      <div id="viewportDims" class="viewport-gate-dims tabular">0 × 0 (min 900 × 600)</div>
    </div>
  </div>

  <!-- Application Shell -->
  <div id="appShell" class="app-shell">
    <!-- Global Bar (48px) -->
    <header class="global-bar" role="banner">
      <div class="global-bar-left">
        <button
          id="navToggleBtn"
          class="icon-btn"
          type="button"
          aria-label="Toggle navigation"
          aria-expanded="true"
          title="Toggle navigation"
          onclick="toggleNav()"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
        </button>
        <div class="brand-mark">
          <span class="brand-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>
          </span>
          <span class="brand-name">IT Service Desk</span>
          <span class="version-badge tabular">v2.0</span>
        </div>
      </div>

      <div class="global-search-wrap">
        <span class="global-search-icon" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        </span>
        <input
          id="globalSearch"
          class="global-search-input"
          type="text"
          placeholder="Search sessions, users, tickets, or drives..."
          aria-label="Global search"
          oninput="syncSearchFromGlobal(this.value)"
        />
        <span class="global-search-kbd">/</span>
      </div>

      <div class="global-bar-right">
        <span class="status-chip">Live Sync</span>
        <button
          id="themeToggleBtn"
          class="icon-btn"
          type="button"
          aria-label="Toggle color theme"
          title="Toggle light or dark theme"
          onclick="toggleTheme()"
        >
          <svg id="themeIconSun" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:none;"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
          <svg id="themeIconMoon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
        </button>
      </div>
    </header>

    <!-- Three-Panel Workspace -->
    <div id="workspace" class="workspace">
      <div id="navCompactSpacer" class="nav-compact-spacer" aria-hidden="true"></div>
      <div id="p1Backdrop" class="p1-drawer-backdrop" onclick="closeCompactDrawer()"></div>

      <!-- Panel 1: Left Navigation (Outcomes & Diagnostics — Single Source of Truth) -->
      <nav id="panel1" class="panel-1" aria-label="Chat queues">
        <div class="p1-scroll">
          <div class="p1-section-label">Chat Outcomes</div>
          <button class="nav-row" type="button" data-nav="ALL" aria-selected="true" title="All Chats" onclick="selectNav('ALL')">
            <span class="nav-row-left">
              <span class="nav-icon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg></span>
              <span class="nav-label">All Chats</span>
            </span>
            <span id="navCountAll" class="nav-count tabular">0</span>
          </button>

          <button class="nav-row" type="button" data-nav="DEFLECTED" aria-selected="false" title="Resolved in Chat (No Ticket Needed)" onclick="selectNav('DEFLECTED')">
            <span class="nav-row-left">
              <span class="nav-icon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg></span>
              <span class="nav-label">Deflected in Chat</span>
            </span>
            <span id="navCountDeflected" class="nav-count tabular">0</span>
          </button>

          <button class="nav-row" type="button" data-nav="OPEN" aria-selected="false" title="Open / In-Progress IT Tickets" onclick="selectNav('OPEN')">
            <span class="nav-row-left">
              <span class="nav-icon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/></svg></span>
              <span class="nav-label">Open Tickets</span>
            </span>
            <span id="navCountOpen" class="nav-count tabular">0</span>
          </button>

          <button class="nav-row" type="button" data-nav="RESOLVED" aria-selected="false" title="Resolved IT Tickets" onclick="selectNav('RESOLVED')">
            <span class="nav-row-left">
              <span class="nav-icon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>
              <span class="nav-label">Resolved Tickets</span>
            </span>
            <span id="navCountResolved" class="nav-count tabular">0</span>
          </button>

          <button class="nav-row" type="button" data-nav="CLOSED" aria-selected="false" title="Closed IT Tickets" onclick="selectNav('CLOSED')">
            <span class="nav-row-left">
              <span class="nav-icon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="m9 9 6 6"/><path d="m15 9-6 6"/></svg></span>
              <span class="nav-label">Closed Tickets</span>
            </span>
            <span id="navCountClosed" class="nav-count tabular">0</span>
          </button>

          <div class="p1-section-label">Access Diagnostics</div>
          <button class="nav-row" type="button" data-nav="DIAG_ACCESS" aria-selected="false" title="Confirmed Access (User Holds Grant)" onclick="selectNav('DIAG_ACCESS')">
            <span class="nav-row-left">
              <span class="nav-icon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></span>
              <span class="nav-label">Confirmed Access</span>
            </span>
            <span id="navCountDiagAccess" class="nav-count tabular">0</span>
          </button>

          <button class="nav-row" type="button" data-nav="DIAG_DENIAL" aria-selected="false" title="Confirmed Access Denial" onclick="selectNav('DIAG_DENIAL')">
            <span class="nav-row-left">
              <span class="nav-icon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg></span>
              <span class="nav-label">Access Denied</span>
            </span>
            <span id="navCountDiagDenial" class="nav-count tabular">0</span>
          </button>

          <button class="nav-row" type="button" data-nav="DIAG_INCONCLUSIVE" aria-selected="false" title="Inconclusive (O: Drive / Needs Review)" onclick="selectNav('DIAG_INCONCLUSIVE')">
            <span class="nav-row-left">
              <span class="nav-icon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></span>
              <span class="nav-label">Inconclusive</span>
            </span>
            <span id="navCountDiagInconc" class="nav-count tabular">0</span>
          </button>

          <button class="nav-row" type="button" data-nav="CANCELLED" aria-selected="false" title="Visitor Cancelled Form" onclick="selectNav('CANCELLED')">
            <span class="nav-row-left">
              <span class="nav-icon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg></span>
              <span class="nav-label">Form Cancelled</span>
            </span>
            <span id="navCountCancelled" class="nav-count tabular">0</span>
          </button>

          <div class="p1-section-label">Workspace</div>
          <button class="nav-row" type="button" data-nav="SIMULATE_CHATS" aria-selected="false" title="Simulate Chats (Playwright)" onclick="selectNav('SIMULATE_CHATS')">
            <span class="nav-row-left">
              <span class="nav-icon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg></span>
              <span class="nav-label">Simulate Chats</span>
            </span>
            <span id="navCountSimRuns" class="nav-count tabular">0</span>
          </button>
        </div>
      </nav>

      <!-- Left Overlay Splitter (Wide mode only when P1 expanded) -->
      <div id="leftSplitter" class="splitter" role="separator" aria-orientation="vertical" aria-label="Resize navigation panel" tabindex="0"></div>

      <!-- Panel 2: Master Chat List -->
      <section id="panel2" class="panel-2" aria-label="Comm100 chats">
        <div class="p2-header">
          <div class="p2-title-group">
            <h2 id="p2Title" class="p2-title">All Chats</h2>
            <span id="p2Count" class="p2-count tabular" aria-live="polite">0</span>
          </div>
          <div class="p2-actions">
            <button
              id="exportListBtn"
              class="icon-btn"
              type="button"
              aria-label="Export filtered sessions CSV"
              title="Export filtered sessions (CSV)"
              onclick="exportFilteredList()"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            </button>
            <button
              id="refreshListBtn"
              class="icon-btn"
              type="button"
              aria-label="Refresh sessions"
              title="Refresh sessions"
              onclick="loadData(true)"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
            </button>
          </div>
        </div>

        <div class="p2-search-row">
          <div class="p2-search-wrap">
            <span class="p2-search-icon" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            </span>
            <input
              id="panelSearch"
              class="p2-search-input"
              type="text"
              placeholder="Filter list..."
              aria-label="Filter session list"
              oninput="onPanelSearchInput(this.value)"
            />
          </div>
          <select id="deptFilter" class="p2-dept-select" aria-label="Filter by department" onchange="onDeptFilterChange(this.value)">
            <option value="ALL">All Depts</option>
            <option value="Finance">Finance</option>
            <option value="Human Resources">HR</option>
            <option value="Engineering">Engineering</option>
            <option value="Legal">Legal</option>
            <option value="Marketing">Marketing</option>
          </select>
        </div>

        <div id="p2ResetRow" class="p2-chip-bar" style="display:none; justify-content:space-between;">
          <span id="p2ActiveFilterNote" style="font-size:11px; color:var(--text-secondary);">Active filters applied</span>
          <button id="resetFiltersBtn" class="reset-link" type="button" onclick="resetFilters()">Reset</button>
        </div>

        <div id="p2Stream" class="p2-stream" role="listbox" aria-label="Chat sessions"></div>
      </section>

      <!-- Right Overlay Splitter -->
      <div id="rightSplitter" class="splitter" role="separator" aria-orientation="vertical" aria-label="Resize list and detail panels" tabindex="0"></div>

      <!-- Panel 3: Detail -->
      <main id="panel3" class="panel-3" aria-label="Session details">
        <div id="p3Empty" class="empty-state">
          <div class="empty-state-title">No session selected</div>
          <div>Select a conversation from the list to inspect diagnostics, IT case controls, metadata, and transcripts.</div>
        </div>

        <div id="p3Content" style="display:none; flex:1; min-height:0; flex-direction:column;">
          <div class="p3-toolbar">
            <div class="p3-toolbar-left">
              <h1 id="p3Title" class="p3-doc-title">Session</h1>
              <span id="p3VerdictBadge" class="badge badge-neutral">N/A</span>
            </div>
            <div class="p3-toolbar-actions">
              <button
                class="copy-pill"
                type="button"
                aria-label="Copy AI Summary"
                title="Copy AI Summary (Previous -> Action -> Present)"
                onclick="copySelectedAiSummary()"
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                <span>Copy AI Summary</span>
              </button>
              <button
                class="icon-btn bordered"
                type="button"
                aria-label="Copy selected session JSON"
                title="Copy raw session JSON"
                onclick="copySelectedRaw()"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              </button>
              <button
                class="icon-btn bordered"
                type="button"
                aria-label="Export selected session JSON"
                title="Export selected session JSON"
                onclick="exportSelectedJson()"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              </button>
            </div>
          </div>

          <div class="p3-tabs" role="tablist" aria-label="Detail sections">
            <button class="p3-tab" type="button" role="tab" data-tab="OVERVIEW" aria-selected="true" onclick="selectTab('OVERVIEW')">Comm100 Flow &amp; Summary</button>
            <button class="p3-tab" type="button" role="tab" data-tab="WEB_HTTPS" aria-selected="false" onclick="selectTab('WEB_HTTPS')">Web Hit &amp; HTTPS</button>
            <button class="p3-tab" type="button" role="tab" data-tab="TOOL_CALLS" aria-selected="false" onclick="selectTab('TOOL_CALLS')">API Calls &amp; Answers</button>
            <button class="p3-tab" type="button" role="tab" data-tab="METADATA" aria-selected="false" onclick="selectTab('METADATA')">Comm100 Params &amp; Location</button>
            <button class="p3-tab" type="button" role="tab" data-tab="TRANSCRIPT" aria-selected="false" onclick="selectTab('TRANSCRIPT')">Database &amp; Transcript</button>
          </div>

          <div id="p3Body" class="p3-body"></div>
        </div>
      </main>

      <!-- Embedded Simulate Chats (Playwright) Workspace (no separate URL) -->
      <section id="simWorkspace" class="sim-workspace" aria-label="Simulate Chats Playwright Configuration">
        <div class="sim-header">
          <div class="sim-title-row">
            <h2 class="sim-title">Simulate Chats (Playwright)</h2>
            <span id="simStatusBadge" class="badge badge-neutral">READY</span>
          </div>
          <div class="sim-header-actions">
            <span id="simDbChip" class="badge badge-neutral tabular">DB: 0 chats · 0 cases</span>
            <button class="btn btn-secondary" type="button" onclick="saveSimConfig()">Save Config</button>
            <button class="btn btn-secondary" type="button" onclick="clearDbFromUi()">Clear DB</button>
            <button class="btn btn-secondary" type="button" onclick="loadPlaywrightState(true)">Refresh</button>
          </div>
        </div>

        <div class="sim-body">
          <div class="sim-card">
            <div class="sim-card-title">
              <span>Configure Chat Batch</span>
              <span style="font-size:11px; color:var(--text-muted); font-weight:400;">Defaults to 1 sequential browser (one chat after another) so your screen stays calm.</span>
            </div>

            <div class="sim-grid">
              <div class="sim-field">
                <label for="simSessions">Chats to Run</label>
                <input id="simSessions" class="sim-input tabular" type="number" min="1" max="5000" value="1" oninput="updateSimStartLabel()" />
              </div>
              <div class="sim-field">
                <label for="simSlowMo">Step Slow-Mo (ms)</label>
                <input id="simSlowMo" class="sim-input tabular" type="number" min="0" max="2000" step="25" value="150" />
              </div>
              <div class="sim-field">
                <label for="simPaceMs">Pace Between Chats (ms)</label>
                <input id="simPaceMs" class="sim-input tabular" type="number" min="0" max="30000" step="100" value="1000" />
              </div>
              <div class="sim-field">
                <label for="simMode">Execution Mode</label>
                <select id="simMode" class="sim-select" onchange="onSimModeChange()">
                  <option value="comm100-preview-headed">Live Comm100 Chatbot (Visible Browser)</option>
                  <option value="comm100-preview-headless">Live Comm100 Chatbot (Headless)</option>
                  <option value="local-harness">Local Form + Webhook + Dashboard</option>
                </select>
              </div>
              <div class="sim-field">
                <label for="simScenario">Scenario Mix</label>
                <select id="simScenario" class="sim-select">
                  <option value="">All Scenarios (Success + Errors)</option>
                </select>
              </div>
              <div class="sim-field">
                <label for="simConcurrency">Parallel Browsers (1-4)</label>
                <select id="simConcurrency" class="sim-select">
                  <option value="1" selected>1 (One after another)</option>
                  <option value="2">2</option>
                  <option value="3">3</option>
                  <option value="4">4</option>
                </select>
              </div>
              <div class="sim-field">
                <label for="simSeed">Seed (Reproducible)</label>
                <input id="simSeed" class="sim-input tabular" type="number" min="1" value="4201" />
              </div>
              <div class="sim-field">
                <label for="simStopErrors">Stop After Errors</label>
                <input id="simStopErrors" class="sim-input tabular" type="number" min="1" max="100" value="3" />
              </div>
            </div>

            <div class="sim-grid" style="margin-top:10px;">
              <div class="sim-field" style="grid-column: span 2;">
                <label for="simTargetUrl">Backend Target URL</label>
                <input id="simTargetUrl" class="sim-input" type="text" value="${backendUrlAttr}" />
              </div>
              <div class="sim-field" style="grid-column: span 2;">
                <label for="simPreviewUrl">Comm100 Preview URL</label>
                <input id="simPreviewUrl" class="sim-input" type="text" value="" />
              </div>
              <div class="sim-field">
                <label for="simStepTimeout">Step Timeout (ms)</label>
                <input id="simStepTimeout" class="sim-input tabular" type="number" min="3000" max="120000" step="1000" value="15000" />
              </div>
              <div class="sim-field">
                <label for="simSessionTimeout">Session Timeout (ms)</label>
                <input id="simSessionTimeout" class="sim-input tabular" type="number" min="10000" max="300000" step="5000" value="90000" />
              </div>
              <div class="sim-field">
                <label for="simRunBudget">Run Budget (ms)</label>
                <input id="simRunBudget" class="sim-input tabular" type="number" min="30000" max="7200000" step="60000" value="3600000" />
              </div>
            </div>

            <div class="sim-checks">
              <label class="sim-check"><input id="simRecordVideo" type="checkbox" checked /> Record Video (.webm)</label>
              <label class="sim-check"><input id="simScreenshots" type="checkbox" /> Capture Masked Screenshots</label>
              <label class="sim-check"><input id="simCleanup" type="checkbox" /> Cleanup Synthetic Harness Rows After Run</label>
              <label class="sim-check"><input id="simConfirmScale" type="checkbox" /> Confirm Scale (&gt;100 sessions)</label>
            </div>

            <div class="sim-actions">
              <button id="simStartBtn" class="btn btn-primary" type="button" onclick="startSimRun(null)">Start 1 Simulated Chat</button>
              <button id="simStopBtn" class="btn btn-danger" type="button" onclick="stopSimRun()" style="display:none;">Stop Active Run</button>
              <button class="btn btn-secondary" type="button" onclick="selectNav('ALL'); loadData(true);">View Simulated Chats in Explorer</button>
            </div>
          </div>

          <div id="simLiveLogCard" class="sim-card" style="display:none;">
            <div class="sim-card-title">
              <span>Live Playwright Execution Output</span>
              <span id="simLivePid" class="badge badge-neutral tabular"></span>
            </div>
            <pre id="simLogPre" class="payload-pre" style="max-height:220px; overflow-y:auto;"></pre>
          </div>

          <div id="simPreviewCard" class="sim-card" style="display:none;">
            <div class="sim-card-title">
              <span id="simPreviewTitle">Run Output</span>
              <button class="btn btn-secondary" type="button" onclick="document.getElementById('simPreviewCard').style.display='none'">Close</button>
            </div>
            <div id="simPreviewBody"></div>
          </div>

          <div class="sim-card">
            <div class="sim-card-title">
              <span>Simulation Runs (<span id="simRunsCount">0</span>)</span>
              <span style="font-size:11px; color:var(--text-muted); font-weight:400;">Click Video to watch recordings or Report to run dry-run import validation.</span>
            </div>
            <div style="overflow-x:auto;">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Run ID</th>
                    <th>Mode</th>
                    <th>Status</th>
                    <th>Chats</th>
                    <th>Steps</th>
                    <th>Ambiguous</th>
                    <th>Started</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody id="simRunsTbody"></tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>

  <div id="toastRegion" class="toast-region" aria-live="polite" aria-atomic="true"></div>

  <script>
    const MIN_SUPPORTED_VIEWPORT_WIDTH = 900;
    const MIN_SUPPORTED_VIEWPORT_HEIGHT = 600;
    const NAV_AUTO_COLLAPSE_MAX_WIDTH = 1440;

    let currentLogs = [];
    let currentCases = [];
    let currentToolCalls = [];
    let currentDbStats = null;
    let filteredLogs = [];
    let selectedLogId = null;
    const copyRegistry = new Map();
    let copySeq = 0;

    let navFilter = 'ALL';
    let searchQuery = '';
    let deptFilter = 'ALL';
    let activeTab = 'OVERVIEW';
    let rawExpanded = true;

    let savedPanel1 = 220;
    let wideCollapsed = false;
    let compactDrawerOpen = false;
    let savedPanel2 = null;
    let prevMode = null;
    let lastFetchId = 0;

    function isCompactMode(w) { return w >= MIN_SUPPORTED_VIEWPORT_WIDTH && w < NAV_AUTO_COLLAPSE_MAX_WIDTH; }
    function isWideMode(w) { return w >= NAV_AUTO_COLLAPSE_MAX_WIDTH; }

    function clamp(val, min, max) {
      return Math.max(min, Math.min(max, val));
    }

    function applyLayoutGeometry() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const gate = document.getElementById('viewportGate');
      const shell = document.getElementById('appShell');
      const dims = document.getElementById('viewportDims');

      dims.textContent = w + ' × ' + h + ' (min 900 × 600)';

      if (w < MIN_SUPPORTED_VIEWPORT_WIDTH || h < MIN_SUPPORTED_VIEWPORT_HEIGHT) {
        gate.classList.add('active');
        shell.classList.add('hidden');
        return;
      }

      gate.classList.remove('active');
      shell.classList.remove('hidden');

      const compact = isCompactMode(w);
      const mode = compact ? 'compact' : 'wide';
      if (prevMode !== mode) {
        compactDrawerOpen = false;
        prevMode = mode;
      }

      const p1 = document.getElementById('panel1');
      const spacer = document.getElementById('navCompactSpacer');
      const backdrop = document.getElementById('p1Backdrop');
      const leftSplitter = document.getElementById('leftSplitter');
      const rightSplitter = document.getElementById('rightSplitter');
      const p2 = document.getElementById('panel2');
      const p3 = document.getElementById('panel3');
      const toggleBtn = document.getElementById('navToggleBtn');

      let displayedPanel1 = 56;

      if (compact) {
        p1.classList.add('nav-compact');
        spacer.classList.add('active');
        leftSplitter.style.display = 'none';
        if (compactDrawerOpen) {
          p1.classList.remove('p1-collapsed');
          p1.classList.add('drawer-open');
          p1.style.width = '220px';
          backdrop.classList.add('open');
          p2.setAttribute('inert', '');
          p3.setAttribute('inert', '');
          toggleBtn.setAttribute('aria-expanded', 'true');
        } else {
          p1.classList.add('p1-collapsed');
          p1.classList.remove('drawer-open');
          p1.style.width = '56px';
          backdrop.classList.remove('open');
          p2.removeAttribute('inert');
          p3.removeAttribute('inert');
          toggleBtn.setAttribute('aria-expanded', 'false');
        }
        displayedPanel1 = 56;
      } else {
        p1.classList.remove('nav-compact', 'drawer-open');
        spacer.classList.remove('active');
        backdrop.classList.remove('open');
        p2.removeAttribute('inert');
        p3.removeAttribute('inert');

        if (wideCollapsed) {
          p1.classList.add('p1-collapsed');
          p1.style.width = '56px';
          displayedPanel1 = 56;
          leftSplitter.style.display = 'none';
          toggleBtn.setAttribute('aria-expanded', 'false');
        } else {
          p1.classList.remove('p1-collapsed');
          displayedPanel1 = clamp(savedPanel1, 180, Math.min(320, w - 340 - 480));
          p1.style.width = displayedPanel1 + 'px';
          leftSplitter.style.display = 'block';
          leftSplitter.style.left = (displayedPanel1 - 2) + 'px';
          toggleBtn.setAttribute('aria-expanded', 'true');
        }
      }

      const defaultP2 = clamp(Math.round(w * 0.25), 340, 460);
      const preferredP2 = savedPanel2 !== null ? savedPanel2 : defaultP2;
      const displayedPanel2 = clamp(preferredP2, 340, Math.min(580, w - displayedPanel1 - 480));
      p2.style.width = displayedPanel2 + 'px';
      rightSplitter.style.left = (displayedPanel1 + displayedPanel2 - 2) + 'px';
    }

    function toggleNav() {
      if (isCompactMode(window.innerWidth)) {
        compactDrawerOpen = !compactDrawerOpen;
        applyLayoutGeometry();
        if (compactDrawerOpen) {
          const firstNav = document.querySelector('#panel1 .nav-row');
          if (firstNav) firstNav.focus();
        }
      } else {
        wideCollapsed = !wideCollapsed;
        applyLayoutGeometry();
      }
    }

    function closeCompactDrawer() {
      if (compactDrawerOpen) {
        compactDrawerOpen = false;
        applyLayoutGeometry();
        document.getElementById('navToggleBtn').focus();
      }
    }

    (function setupSplitters() {
      const leftSplitter = document.getElementById('leftSplitter');
      const rightSplitter = document.getElementById('rightSplitter');
      let activeDrag = null;

      leftSplitter.addEventListener('mousedown', function(e) {
        e.preventDefault();
        activeDrag = 'left';
        leftSplitter.classList.add('dragging');
      });
      rightSplitter.addEventListener('mousedown', function(e) {
        e.preventDefault();
        activeDrag = 'right';
        rightSplitter.classList.add('dragging');
      });

      window.addEventListener('mousemove', function(e) {
        if (!activeDrag) return;
        const w = window.innerWidth;
        if (activeDrag === 'left' && isWideMode(w) && !wideCollapsed) {
          savedPanel1 = clamp(e.clientX, 180, 320);
          applyLayoutGeometry();
        } else if (activeDrag === 'right') {
          const p1Width = isCompactMode(w) || wideCollapsed ? 56 : clamp(savedPanel1, 180, 320);
          savedPanel2 = clamp(e.clientX - p1Width, 340, 580);
          applyLayoutGeometry();
        }
      });

      window.addEventListener('mouseup', function() {
        if (!activeDrag) return;
        leftSplitter.classList.remove('dragging');
        rightSplitter.classList.remove('dragging');
        activeDrag = null;
      });
    })();

    function toggleTheme() {
      const root = document.documentElement;
      const isDark = root.getAttribute('data-theme') === 'dark';
      if (isDark) {
        root.removeAttribute('data-theme');
        document.getElementById('themeIconSun').style.display = 'none';
        document.getElementById('themeIconMoon').style.display = 'block';
      } else {
        root.setAttribute('data-theme', 'dark');
        document.getElementById('themeIconSun').style.display = 'block';
        document.getElementById('themeIconMoon').style.display = 'none';
      }
    }

    function showToast(message) {
      const region = document.getElementById('toastRegion');
      const toast = document.createElement('div');
      toast.className = 'toast';
      toast.textContent = message;
      region.appendChild(toast);
      setTimeout(function() {
        toast.remove();
      }, 2800);
    }

    function escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function copyText(text, label) {
      navigator.clipboard.writeText(String(text || '')).then(function() {
        showToast(label + ' copied to clipboard');
      }).catch(function() {
        showToast('Clipboard copy failed');
      });
    }

    function registerCopy(text, label) {
      const key = 'cp_' + (++copySeq);
      copyRegistry.set(key, { text: String(text == null ? '' : text), label: label || 'Text' });
      return key;
    }

    function copyById(key) {
      const entry = copyRegistry.get(key);
      if (!entry) return;
      copyText(entry.text, entry.label);
    }

    function copyBtn(text, label, btnLabel) {
      const key = registerCopy(text, label);
      if (btnLabel) {
        return '<button class="copy-pill" type="button" onclick="copyById(\\'' + key + '\\')">' +
          '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>' +
          '<span>' + escapeHtml(btnLabel) + '</span></button>';
      }
      return '<button class="icon-btn" type="button" aria-label="Copy ' + escapeHtml(label) + '" title="Copy ' + escapeHtml(label) + '" onclick="copyById(\\'' + key + '\\')">' +
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>' +
        '</button>';
    }

    async function loadData(manual) {
      const fetchId = ++lastFetchId;
      const refreshBtn = document.getElementById('refreshListBtn');
      if (manual && refreshBtn) refreshBtn.disabled = true;

      try {
        const [logsRes, casesRes, callsRes, dbStatsRes] = await Promise.all([
          fetch('/api/webhook-logs', { cache: 'no-store' }),
          fetch('/api/cases', { cache: 'no-store' }),
          fetch('/api/tool-calls', { cache: 'no-store' }),
          fetch('/api/db-stats', { cache: 'no-store' })
        ]);
        if (fetchId !== lastFetchId) return;
        currentLogs = (await logsRes.json()) || [];
        currentCases = (await casesRes.json()) || [];
        currentToolCalls = (await callsRes.json()) || [];
        currentDbStats = await dbStatsRes.json().catch(() => null);
        updateNavCounts();
        applyFilters();
        if (manual) showToast('Sessions refreshed');
      } catch (err) {
        if (manual) showToast('Failed to load backend data');
      } finally {
        if (refreshBtn) refreshBtn.disabled = false;
      }
    }

    function isDeflectedSession(item) {
      return Boolean(item && (item.ticketId === 'DEFLECTED' || item.source === 'BOT_DEFLECTED'));
    }

    function getCallsForSession(item) {
      if (!item) return [];
      const seen = new Map();
      (item.toolCalls || []).forEach(c => { if (c && c.id) seen.set(c.id, c); });
      currentToolCalls.forEach(c => {
        if (c && c.id && c.chatId && c.chatId === item.chatId) {
          seen.set(c.id, c);
        }
      });
      return Array.from(seen.values()).sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    }

    function getSessionOutcome(item) {
      const linkedCase = getCaseForSession(item);
      const deflected = isDeflectedSession(item);
      const hasTicket = Boolean(item.ticketId && item.ticketId !== 'N/A' && item.ticketId !== 'DEFLECTED');
      if (deflected) return 'DEFLECTED';
      if (linkedCase) return linkedCase.status;
      if (hasTicket) return 'OPEN';
      const taskStatus = item.tasks && item.tasks[0] && item.tasks[0].status;
      return taskStatus === 'CANCELLED' ? 'CANCELLED' : 'LOGGED';
    }

    function updateNavCounts() {
      document.getElementById('navCountAll').textContent = currentLogs.length;
      document.getElementById('navCountDeflected').textContent = currentLogs.filter(l => getSessionOutcome(l) === 'DEFLECTED').length;
      document.getElementById('navCountOpen').textContent = currentLogs.filter(l => getSessionOutcome(l) === 'OPEN' || getSessionOutcome(l) === 'IN_PROGRESS').length;
      document.getElementById('navCountResolved').textContent = currentLogs.filter(l => getSessionOutcome(l) === 'RESOLVED').length;
      document.getElementById('navCountClosed').textContent = currentLogs.filter(l => getSessionOutcome(l) === 'CLOSED').length;
      document.getElementById('navCountDiagAccess').textContent = currentLogs.filter(l => l.diagnosticResult === 'CONFIRMED_ACCESS').length;
      document.getElementById('navCountDiagDenial').textContent = currentLogs.filter(l => l.diagnosticResult === 'CONFIRMED_DENIAL').length;
      document.getElementById('navCountDiagInconc').textContent = currentLogs.filter(l => l.diagnosticResult === 'INCONCLUSIVE').length;
      document.getElementById('navCountCancelled').textContent = currentLogs.filter(l => getSessionOutcome(l) === 'CANCELLED').length;
    }

    function selectNav(filter) {
      navFilter = filter;
      document.querySelectorAll('#panel1 .nav-row').forEach(btn => {
        btn.setAttribute('aria-selected', btn.getAttribute('data-nav') === filter ? 'true' : 'false');
      });
      const isSim = filter === 'SIMULATE_CHATS';
      const p2 = document.getElementById('panel2');
      const p3 = document.getElementById('panel3');
      const rs = document.getElementById('rightSplitter');
      const simWs = document.getElementById('simWorkspace');
      if (p2) p2.style.display = isSim ? 'none' : 'flex';
      if (p3) p3.style.display = isSim ? 'none' : 'flex';
      if (rs) rs.style.display = isSim ? 'none' : '';
      if (simWs) simWs.style.display = isSim ? 'flex' : 'none';

      const titles = {
        ALL: 'All Chats',
        DEFLECTED: 'Deflected in Chat',
        OPEN: 'Open Tickets',
        RESOLVED: 'Resolved Tickets',
        CLOSED: 'Closed Tickets',
        DIAG_ACCESS: 'Confirmed Access',
        DIAG_DENIAL: 'Access Denied',
        DIAG_INCONCLUSIVE: 'Inconclusive',
        CANCELLED: 'Form Cancelled',
        SIMULATE_CHATS: 'Simulate Chats (Playwright)'
      };
      document.getElementById('p2Title').textContent = titles[filter] || 'All Chats';
      if (isCompactMode(window.innerWidth) && compactDrawerOpen) {
        compactDrawerOpen = false;
        applyLayoutGeometry();
      }
      if (isSim) {
        loadPlaywrightState(false);
      } else {
        applyFilters();
      }
    }

    function syncSearchFromGlobal(val) {
      searchQuery = val;
      document.getElementById('panelSearch').value = val;
      applyFilters();
    }

    function onPanelSearchInput(val) {
      searchQuery = val;
      document.getElementById('globalSearch').value = val;
      applyFilters();
    }

    function onDeptFilterChange(val) {
      deptFilter = val;
      applyFilters();
    }

    function resetFilters() {
      searchQuery = '';
      deptFilter = 'ALL';
      navFilter = 'ALL';
      document.getElementById('globalSearch').value = '';
      document.getElementById('panelSearch').value = '';
      document.getElementById('deptFilter').value = 'ALL';
      selectNav('ALL');
    }

    function applyFilters() {
      const hasActiveFilters = Boolean(searchQuery.trim() || deptFilter !== 'ALL' || navFilter !== 'ALL');
      document.getElementById('p2ResetRow').style.display = hasActiveFilters ? 'flex' : 'none';

      const q = searchQuery.trim().toLowerCase();

      filteredLogs = currentLogs.filter(function(item) {
        if (deptFilter !== 'ALL' && (item.department || '').toLowerCase() !== deptFilter.toLowerCase()) return false;
        const outcome = getSessionOutcome(item);
        if (navFilter === 'DEFLECTED' && outcome !== 'DEFLECTED') return false;
        if (navFilter === 'OPEN' && outcome !== 'OPEN' && outcome !== 'IN_PROGRESS') return false;
        if (navFilter === 'RESOLVED' && outcome !== 'RESOLVED') return false;
        if (navFilter === 'CLOSED' && outcome !== 'CLOSED') return false;
        if (navFilter === 'CANCELLED' && outcome !== 'CANCELLED') return false;
        if (navFilter === 'DIAG_ACCESS' && item.diagnosticResult !== 'CONFIRMED_ACCESS') return false;
        if (navFilter === 'DIAG_DENIAL' && item.diagnosticResult !== 'CONFIRMED_DENIAL') return false;
        if (navFilter === 'DIAG_INCONCLUSIVE' && item.diagnosticResult !== 'INCONCLUSIVE') return false;
        if (!q) return true;
        return JSON.stringify(item).toLowerCase().indexOf(q) !== -1;
      });

      document.getElementById('p2Count').textContent = filteredLogs.length;
      renderStream();

      if (filteredLogs.length === 0) {
        selectedLogId = null;
        document.getElementById('p3Empty').style.display = 'flex';
        document.getElementById('p3Content').style.display = 'none';
      } else if (!selectedLogId || !filteredLogs.some(f => f.id === selectedLogId)) {
        selectSession(filteredLogs[0].id);
      } else {
        renderDetail();
      }
    }

    function verdictBadgeClass(verdict) {
      if (verdict === 'CONFIRMED_ACCESS') return 'badge-success';
      if (verdict === 'CONFIRMED_DENIAL') return 'badge-danger';
      if (verdict === 'INCONCLUSIVE') return 'badge-warning';
      return 'badge-neutral';
    }

    function caseStatusBadgeClass(status) {
      if (status === 'RESOLVED') return 'badge-success';
      if (status === 'IN_PROGRESS') return 'badge-warning';
      if (status === 'CLOSED') return 'badge-neutral';
      return 'badge-neutral';
    }

    function getCaseForSession(item) {
      if (!item || !item.ticketId || item.ticketId === 'N/A') return null;
      return currentCases.find(c => c.id === item.ticketId) || null;
    }

    function buildToolCallAiSummary(call) {
      const hm = call.httpMeta || {};
      const reqStr = call.requestBody ? JSON.stringify(call.requestBody) : (call.requestQuery ? JSON.stringify(call.requestQuery) : 'none');
      const respObj = call.responseBody;
      const respSummary = typeof respObj === 'string'
        ? respObj
        : (respObj ? JSON.stringify(respObj) : 'empty');
      const errNote = call.statusCode >= 400
        ? ('Error/Failure HTTP ' + call.statusCode + ': ' + (respObj && respObj.error ? respObj.error : respSummary))
        : ('Completed cleanly with HTTP ' + call.statusCode + ' in ' + call.durationMs + 'ms.');
      const dbLines = (call.dbTrace && call.dbTrace.length > 0)
        ? call.dbTrace.map(d => '  - [' + d.operation + '] ' + d.targetDb + ' -> ' + d.table + ': ' + d.detail).join('\\n')
        : '  - Recorded in tool_calls (and EventsDB if enabled)';

      return [
        'AI DEBUG SUMMARY (' + call.method + ' ' + call.path + ')',
        '1. What I Did / Web Hit:',
        '   - Sent ' + call.method + ' to ' + (hm.fullUrl || call.path) + ' via ' + (hm.ingressType || '${expressLabel}'),
        '   - Client IP: ' + (hm.clientIp || 'N/A') + (hm.cfRay ? ' | CF-Ray: ' + hm.cfRay : '') + ' | Chat ID: ' + (call.chatId || 'N/A'),
        '2. Previous / Input Parameters:',
        '   - Tool: ' + call.toolName,
        '   - Input: ' + reqStr.slice(0, 500),
        '3. Present Result & Outcome:',
        '   - ' + errNote,
        '   - Response: ' + respSummary.slice(0, 500),
        '4. How Database Stored It:',
        dbLines
      ].join('\\n');
    }

    function buildSessionAiSummary(item, caseRecord, calls) {
      const ci = item.clientInfo || {};
      const locationStr = [ci.city, ci.state, ci.country].filter(Boolean).join(', ') || 'Unknown location';
      const ingressCalls = calls.filter(c => c.httpMeta);
      const firstIngress = ingressCalls.length > 0 ? ingressCalls[0].httpMeta : null;
      const webPathStr = firstIngress
        ? (firstIngress.ingressType + ' (' + firstIngress.host + ', IP ' + (firstIngress.clientIp || ci.ip || 'N/A') + ')')
        : ('Comm100 Webhook -> ${expressLabel} (IP ' + (ci.ip || 'N/A') + ')');

      const deflected = isDeflectedSession(item);
      const presentState = deflected
        ? 'DEFLECTED (Resolved directly in Comm100 chat; 0 IT tickets raised)'
        : (caseRecord
            ? ('Ticket ' + caseRecord.id + ' is currently ' + caseRecord.status + ' (Assigned: ' + caseRecord.assignedTeam + ')')
            : ('Chat logged with diagnostic ' + (item.diagnosticResult || 'N/A') + ' (no ticket created yet)'));

      const callSteps = calls.length > 0
        ? calls.map((c, idx) => '  ' + (idx + 1) + '. ' + c.method + ' ' + c.path + ' [' + c.statusCode + ', ' + c.durationMs + 'ms] -> ' + c.toolName).join('\\n')
        : '  (No linked tool calls recorded yet)';

      const historySteps = (caseRecord && caseRecord.history && caseRecord.history.length > 0)
        ? caseRecord.history.map((h, idx) => '  ' + (idx + 1) + '. [' + new Date(h.timestamp).toLocaleString() + '] ' + h.action + ' by ' + h.actor + ' (' + h.note + ')').join('\\n')
        : '';

      const errors = calls.filter(c => c.statusCode >= 400);
      const errorLine = errors.length > 0
        ? ('Errors Encountered: ' + errors.map(e => e.method + ' ' + e.path + ' -> HTTP ' + e.statusCode).join('; '))
        : 'Errors Encountered: None (all API calls succeeded with HTTP 2xx/3xx).';

      return [
        'END-TO-END AI SUMMARY — Chat ' + item.chatId,
        '--------------------------------------------------',
        '1. What Happened (User & Comm100 Input):',
        '   - Employee: ' + (item.visitorName || 'Visitor') + ' (' + (item.visitorEmail || 'N/A') + ') | Dept: ' + (item.department || 'General'),
        '   - Location & Client: ' + locationStr + ' | Browser: ' + (ci.browser || 'N/A') + ' | OS: ' + (ci.operatingSystem || 'N/A'),
        '   - Request: ' + (item.drive || 'N/A') + ' -> ' + (item.folder || 'N/A') + ' | Operation: ' + (item.operation || 'N/A') + ' | Symptom: ' + (item.symptom || 'N/A'),
        '   - Description: "' + (item.description || 'N/A') + '"',
        '2. How Web Hitting & API Execution Worked (' + calls.length + ' tool calls):',
        '   - Ingress: ' + webPathStr,
        callSteps,
        '3. Previous Diagnostic State -> Present Outcome:',
        '   - Previous / Diagnostic Verdict: ' + (item.diagnosticResult || 'N/A') + (item.diagExplanation ? ' — ' + item.diagExplanation : ''),
        '   - Present Status: ' + presentState,
        '   - ' + errorLine,
        ...(historySteps ? ['4. Ticket Lifecycle History:', historySteps] : []),
        '5. Database Persistence:',
        '   - Saved in chat_sessions (PK=' + item.chatId + '), ' + calls.length + ' rows in tool_calls' + (caseRecord ? (', ticket ' + caseRecord.id + ' in it_cases + ' + (caseRecord.history ? caseRecord.history.length : 0) + ' rows in it_case_history') : ', 0 rows in it_cases') + '.'
      ].join('\\n');
    }

    function renderStream() {
      const container = document.getElementById('p2Stream');

      if (filteredLogs.length === 0) {
        container.innerHTML = '<div class="empty-state"><div class="empty-state-title">No matching chats</div><div>Adjust search or filters, or start a live Comm100 chat.</div></div>';
        return;
      }

      container.innerHTML = filteredLogs.map(function(item) {
        const selected = item.id === selectedLogId;
        const timeStr = new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const title = (item.visitorName || item.visitorEmail || 'Visitor') + (item.drive && item.drive !== 'N/A' ? ' — ' + item.drive : '');
        const meta = (item.department || 'General') + (item.folder && item.folder !== 'N/A' ? ' · ' + item.folder : '');
        const linkedCase = getCaseForSession(item);
        const deflected = isDeflectedSession(item);
        const hasTicket = Boolean(item.ticketId && item.ticketId !== 'N/A' && item.ticketId !== 'DEFLECTED');
        const taskStatus = item.tasks && item.tasks[0] && item.tasks[0].status;
        const statusText = deflected ? 'DEFLECTED' : (linkedCase ? linkedCase.status : (hasTicket ? 'OPEN' : (taskStatus === 'CANCELLED' ? 'CANCELLED' : 'LOGGED')));
        const statusCls = deflected ? 'badge-success' : (linkedCase ? caseStatusBadgeClass(linkedCase.status) : (taskStatus === 'CANCELLED' ? 'badge-warning' : 'badge-neutral'));
        const callCount = getCallsForSession(item).length;

        return \`
          <button class="stream-row" type="button" role="option" aria-selected="\${selected}" onclick="selectSession('\${item.id}')">
            <div class="stream-line-1">
              <span class="stream-title">\${escapeHtml(title)}</span>
              <span class="stream-time tabular">\${escapeHtml(timeStr)}</span>
            </div>
            <div class="stream-line-2">
              <span class="stream-meta">\${escapeHtml(meta)}</span>
              <span class="stream-badges">
                <span class="badge badge-neutral tabular">\${callCount} calls</span>
                \${hasTicket ? '<span class="badge badge-neutral tabular">' + escapeHtml(item.ticketId) + '</span>' : ''}
                <span class="badge \${statusCls}">\${escapeHtml(statusText)}</span>
              </span>
            </div>
          </button>
        \`;
      }).join('');
    }

    function selectSession(id) {
      selectedLogId = id;
      renderStream();
      renderDetail();
    }

    function selectTab(tab) {
      activeTab = tab;
      document.querySelectorAll('.p3-tab').forEach(t => {
        t.setAttribute('aria-selected', t.getAttribute('data-tab') === tab ? 'true' : 'false');
      });
      renderDetail();
    }

    function toggleRawDisclosure() {
      rawExpanded = !rawExpanded;
      renderDetail();
    }

    let updatingCaseId = null;

    async function updateTicketStatus(ticketId, newStatus) {
      if (updatingCaseId === ticketId) return;
      const currentCase = currentCases.find(c => c.id === ticketId);
      if (currentCase && currentCase.status === 'CLOSED') {
        showToast('Case ' + ticketId + ' is CLOSED and cannot be modified');
        return;
      }
      if (currentCase && currentCase.status === newStatus) {
        return;
      }
      const noteEl = document.getElementById('caseNoteInput');
      const defaultNotes = {
        IN_PROGRESS: 'Work started by IT Service Desk',
        RESOLVED: 'Issue resolved by IT Service Desk',
        CLOSED: 'Ticket closed by IT Service Desk'
      };
      const note = (noteEl && noteEl.value.trim()) || defaultNotes[newStatus] || ('Status updated to ' + newStatus);
      updatingCaseId = ticketId;
      document.querySelectorAll('.case-controls button').forEach(btn => { btn.disabled = true; });
      try {
        const res = await fetch('/api/cases/' + encodeURIComponent(ticketId), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Caller': 'dashboard-ui' },
          body: JSON.stringify({ status: newStatus, note: note, actor: 'IT Service Desk (Dashboard UI)' })
        });
        if (res.ok) {
          showToast('Case ' + ticketId + ' updated to ' + newStatus);
          await loadData(false);
        } else {
          const errBody = await res.json().catch(() => null);
          showToast((errBody && errBody.error) || ('Failed to update case ' + ticketId));
          renderDetail();
        }
      } catch (err) {
        showToast('Error updating case status');
        renderDetail();
      } finally {
        updatingCaseId = null;
      }
    }

    function renderKvCopyItem(label, value, copyLabel) {
      const displayVal = (value !== undefined && value !== null && String(value).trim() !== '') ? String(value) : 'N/A';
      return \`
        <div class="kv-item">
          <span class="kv-label">\${escapeHtml(label)}</span>
          <div class="kv-value-row">
            <span class="kv-value">\${escapeHtml(displayVal)}</span>
            \${displayVal !== 'N/A' ? copyBtn(displayVal, copyLabel || label) : ''}
          </div>
        </div>
      \`;
    }

    function renderDetail() {
      copyRegistry.clear();
      const tabsEl = document.querySelector('.p3-tabs');
      if (tabsEl) tabsEl.style.display = 'flex';
      const item = filteredLogs.find(l => l.id === selectedLogId);
      if (!item) return;

      document.getElementById('p3Empty').style.display = 'none';
      const content = document.getElementById('p3Content');
      content.style.display = 'flex';

      document.getElementById('p3Title').textContent = (item.visitorName || item.visitorEmail) + (item.folder && item.folder !== 'N/A' ? ' — ' + item.folder : '');
      const verdictBadge = document.getElementById('p3VerdictBadge');

      const body = document.getElementById('p3Body');
      const caseRecord = getCaseForSession(item);
      const deflected = isDeflectedSession(item);
      const calls = getCallsForSession(item);
      const isChatDone = Boolean(item.event === 'ChatEnded' || item.chatTranscript);
      const totalDurationMs = calls.reduce((sum, c) => sum + (Number(c.durationMs) || 0), 0);
      const taskStatus = item.tasks && item.tasks[0] && item.tasks[0].status;
      const toolbarStatus = deflected ? 'DEFLECTED' : (caseRecord ? caseRecord.status : (item.ticketId && item.ticketId !== 'N/A' ? 'OPEN' : (taskStatus === 'CANCELLED' ? 'CANCELLED' : 'LOGGED')));
      verdictBadge.textContent = toolbarStatus;
      verdictBadge.className = 'badge ' + (deflected ? 'badge-success' : (caseRecord ? caseStatusBadgeClass(caseRecord.status) : (taskStatus === 'CANCELLED' ? 'badge-warning' : 'badge-neutral')));

      const aiSummaryText = buildSessionAiSummary(item, caseRecord, calls);

      if (activeTab === 'OVERVIEW') {
        const groupsText = (item.groups && item.groups.length > 0) ? item.groups.join(', ') : 'N/A';
        const historyRows = (caseRecord && caseRecord.history) ? caseRecord.history.map(h => \`
          <tr>
            <td class="tabular">\${escapeHtml(new Date(h.timestamp).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}</td>
            <td>\${escapeHtml(h.action)}</td>
            <td>\${escapeHtml(h.actor)}</td>
            <td>\${escapeHtml(h.note)}</td>
          </tr>
        \`).join('') : '';

        const firstHttp = calls.find(c => c.httpMeta)?.httpMeta;
        const ingressLabel = firstHttp ? firstHttp.ingressType : 'Comm100 Webhook -> Express :3000';
        const diagCall = calls.find(c => c.path && c.path.indexOf('/api/diagnose') !== -1);
        const resolveCall = calls.find(c => c.path && (c.path.indexOf('/api/resolve') !== -1 || c.path.indexOf('/api/cases') !== -1));
        const catalogCalls = calls.filter(c => c.path && c.path.indexOf('/api/catalog') !== -1);
        const webhookCall = calls.find(c => c.path && c.path.indexOf('/api/comm100-webhook') !== -1);
        const diagResp = (diagCall && diagCall.responseBody && typeof diagCall.responseBody === 'object') ? diagCall.responseBody : null;
        const resolveResp = (resolveCall && resolveCall.responseBody && typeof resolveCall.responseBody === 'object') ? resolveCall.responseBody : null;
        const clickedOption = (resolveCall && resolveCall.requestBody && (resolveCall.requestBody.question || resolveCall.requestBody.originalQuestion)) || (deflected ? 'Issue Resolved (No Ticket Needed)' : (caseRecord ? 'Not Resolved - Raise Ticket' : 'Pending'));

        const comm100StepsHtml = \`
          <tr>
            <td><strong>1. Directory &amp; Form</strong></td>
            <td>Visitor opened Comm100 custom form and typed email <code>\${escapeHtml(item.visitorEmail)}</code>.</td>
            <td><code>/api/catalog</code> (\${catalogCalls.length} call\${catalogCalls.length === 1 ? '' : 's'}) returned \${escapeHtml(item.department)} drives &amp; folders.</td>
            <td>Form populated authorized drives &amp; folders dynamically; Postmate emitted form values to Comm100 variables.</td>
          </tr>
          <tr>
            <td><strong>2. Diagnostic Webhook</strong></td>
            <td>Comm100 Webhook 1 sent form fields (Drive, Folder, Operation, Symptom, Description) to <code>POST /api/diagnose</code>.</td>
            <td>\${diagResp ? ('Verdict <strong>' + escapeHtml(diagResp.result) + '</strong> + dynamic <code>chat_message</code>.') : ('Diagnostic: <strong>' + escapeHtml(item.diagnosticResult || 'N/A') + '</strong>')}</td>
            <td>Comm100 saved <code>Variable.chat_message</code> &amp; <code>Variable.diag_result</code>, displayed steps in chat, and showed 2 Send Options buttons.</td>
          </tr>
          <tr>
            <td><strong>3. User Choice &amp; Resolution</strong></td>
            <td>Visitor clicked <strong>\${escapeHtml(clickedOption)}</strong>; Comm100 sent it in <code>question</code> to <code>POST /api/resolve</code>.</td>
            <td>\${resolveResp ? (resolveResp.ticket_created ? ('Created ticket <strong>' + escapeHtml(resolveResp.ticket_id) + '</strong> (OPEN).') : ('Returned <strong>DEFLECTED</strong> (0 tickets created).')) : (deflected ? 'Returned DEFLECTED (0 tickets created).' : (caseRecord ? ('Created ' + escapeHtml(caseRecord.id)) : 'Waiting for user click'))}</td>
            <td>Comm100 overwrote <code>Variable.chat_message</code> with API reply: <em>\${escapeHtml((resolveResp && resolveResp.chat_message) || (deflected ? 'Glad that resolved your issue! No IT ticket was created.' : (caseRecord ? ('Ticket ' + caseRecord.id + ' raised.') : 'Pending')))}</em></td>
          </tr>
          <tr>
            <td><strong>4. Chat Completion</strong></td>
            <td>Comm100 fired <code>ChatEnded</code> webhook to <code>POST /api/comm100-webhook</code> when conversation ended.</td>
            <td>\${webhookCall ? ('HTTP ' + webhookCall.statusCode + ' in ' + webhookCall.durationMs + 'ms; saved full transcript.') : (isChatDone ? 'ChatEnded received &amp; persisted.' : 'Waiting for ChatEnded event...')}</td>
            <td>\${isChatDone ? ('<strong>Chat Done:</strong> Total <strong>' + calls.length + '</strong> API calls executed (' + totalDurationMs + 'ms backend total).') : ('Chat still active (' + calls.length + ' calls so far).')}</td>
          </tr>
        \`;

        body.innerHTML = \`
          <section class="flat-section">
            <div class="section-heading-row">
              <h3 class="section-heading">End-to-End Execution &amp; Chat Status</h3>
              <div style="display:flex; gap:6px; align-items:center;">
                <span class="badge \${isChatDone ? 'badge-success' : 'badge-warning'}">\${isChatDone ? 'CHAT DONE' : 'CHAT ACTIVE'}</span>
                <span class="badge badge-neutral tabular">\${calls.length} API CALLS · \${totalDurationMs}ms</span>
                \${copyBtn(aiSummaryText, 'End-to-End AI Summary', 'Copy AI Summary')}
              </div>
            </div>
            <div class="pipeline-grid" style="margin-bottom:12px;">
              <div class="pipeline-step done">
                <span class="pipeline-step-num">1. Comm100 Chat</span>
                <span class="pipeline-step-title">\${escapeHtml(item.visitorName || 'Visitor')}</span>
                <span class="pipeline-step-sub">\${escapeHtml(item.drive || 'N/A')} · \${escapeHtml(item.folder || 'N/A')}</span>
              </div>
              <div class="pipeline-step \${calls.length > 0 ? 'done' : ''}">
                <span class="pipeline-step-num">2. Web &amp; HTTPS</span>
                <span class="pipeline-step-title">\${calls.length} API Calls</span>
                <span class="pipeline-step-sub">\${escapeHtml(ingressLabel)}</span>
              </div>
              <div class="pipeline-step \${item.diagnosticResult && item.diagnosticResult !== 'N/A' ? 'done' : ''}">
                <span class="pipeline-step-num">3. ACL Diagnostic</span>
                <span class="pipeline-step-title">\${escapeHtml(item.diagnosticResult || 'PENDING')}</span>
                <span class="pipeline-step-sub">\${escapeHtml(item.department || 'General')} SAML check</span>
              </div>
              <div class="pipeline-step \${deflected || caseRecord ? 'done' : ''}">
                <span class="pipeline-step-num">4. Resolution</span>
                <span class="pipeline-step-title">\${escapeHtml(deflected ? 'Deflected in Chat' : (caseRecord ? caseRecord.id + ' (' + caseRecord.status + ')' : 'In Progress'))}</span>
                <span class="pipeline-step-sub">\${deflected ? '0 tickets raised' : (caseRecord ? caseRecord.assignedTeam : 'Awaiting choice')}</span>
              </div>
              <div class="pipeline-step done">
                <span class="pipeline-step-num">5. PostgreSQL</span>
                <span class="pipeline-step-title">\${currentDbStats && currentDbStats.connected ? escapeHtml(currentDbStats.database) : 'In-Memory'}</span>
                <span class="pipeline-step-sub">chat_sessions + \${calls.length} tool_calls\${caseRecord ? ' + it_cases' : ''}</span>
              </div>
            </div>
            <div class="ai-summary-box">\${escapeHtml(aiSummaryText)}</div>
          </section>

          <section class="flat-section">
            <div class="section-heading-row">
              <h3 class="section-heading">How Comm100 Handles &amp; Responds (Step-by-Step)</h3>
              \${copyBtn(JSON.stringify({ chatId: item.chatId, isChatDone, totalCalls: calls.length, clickedOption, diagResult: item.diagnosticResult, outcome: deflected ? 'DEFLECTED' : (caseRecord ? caseRecord.id : 'PENDING') }, null, 2), 'Comm100 Flow Summary', 'Copy Flow')}
            </div>
            <table class="data-table">
              <thead><tr><th>Stage</th><th>What Comm100 Sent</th><th>What Backend API Answered</th><th>How Comm100 Responded in Chat</th></tr></thead>
              <tbody>\${comm100StepsHtml}</tbody>
            </table>
          </section>

          <section class="flat-section">
            <div class="section-heading-row">
              <h3 class="section-heading">Requester, SAML &amp; Drive Details</h3>
              <div style="display:flex; gap:6px; align-items:center;">
                \${item.ticketId && item.ticketId !== 'N/A' ? '<span class="badge badge-neutral tabular">' + escapeHtml(item.ticketId) + '</span>' : ''}
                \${copyBtn(JSON.stringify({ email: item.visitorEmail, department: item.department, groups: item.groups, drive: item.drive, folder: item.folder, operation: item.operation, symptom: item.symptom, description: item.description, diagnosticResult: item.diagnosticResult, diagExplanation: item.diagExplanation }, null, 2), 'Requester & Diagnostic JSON', 'Copy Details')}
              </div>
            </div>
            <div class="kv-grid">
              \${renderKvCopyItem('Employee', (item.visitorName || 'Visitor') + (item.jobTitle ? ' (' + item.jobTitle + ')' : ''), 'Employee')}
              \${renderKvCopyItem('Work Email', item.visitorEmail, 'Email')}
              \${renderKvCopyItem('Department & Manager', (item.department || 'General') + (item.managerEmail ? ' · ' + item.managerEmail : ''), 'Department & Manager')}
              \${renderKvCopyItem('SAML Security Groups', groupsText, 'SAML Groups')}
              \${renderKvCopyItem('Shared Drive', item.drive, 'Shared Drive')}
              \${renderKvCopyItem('Target Folder', item.folder, 'Target Folder')}
              \${renderKvCopyItem('Operation & Symptom', (item.operation || 'N/A') + ' · ' + (item.symptom || 'N/A'), 'Operation & Symptom')}
              \${renderKvCopyItem('Description', item.description || 'N/A', 'Description')}
              <div class="kv-item">
                <span class="kv-label">Diagnostic Result</span>
                <div class="kv-value-row">
                  <span class="badge \${verdictBadgeClass(item.diagnosticResult)}">\${escapeHtml(item.diagnosticResult || 'N/A')}</span>
                  \${copyBtn(item.diagnosticResult || 'N/A', 'Diagnostic Result')}
                </div>
              </div>
            </div>
            \${item.diagExplanation ? '<div class="callout" style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;"><div><strong>Diagnostic Engine:</strong> ' + escapeHtml(item.diagExplanation) + '</div>' + copyBtn(item.diagExplanation, 'Diagnostic Explanation') + '</div>' : ''}
          </section>

          <section class="flat-section">
            <div class="section-heading-row">
              <h3 class="section-heading">\${deflected ? 'Deflected in Comm100 (No Ticket Needed)' : (caseRecord ? 'IT Case Management (' + escapeHtml(caseRecord.id) + ')' : 'Chat Outcome Summary')}</h3>
              <span class="badge \${deflected ? 'badge-success' : (caseRecord ? caseStatusBadgeClass(caseRecord.status) : 'badge-neutral')}">\${escapeHtml(deflected ? 'DEFLECTED' : (caseRecord ? caseRecord.status : (item.tasks && item.tasks[0] ? item.tasks[0].status : 'LOGGED')))}</span>
            </div>
            <div class="kv-grid">
              \${renderKvCopyItem('Assigned Team', deflected ? 'Self-Resolved in Comm100' : (caseRecord ? caseRecord.assignedTeam : (item.tasks && item.tasks[0] ? item.tasks[0].assignedTo : 'IT Service Desk')), 'Assigned Team')}
              \${renderKvCopyItem('Policy Approval', deflected ? 'DEFLECTED' : (caseRecord ? caseRecord.approvalStatus : 'N/A'), 'Approval Status')}
            </div>
            <div class="callout"><strong>Outcome:</strong> \${escapeHtml(item.tasks && item.tasks[0] ? item.tasks[0].actionRequired : 'Review request')}</div>
            \${caseRecord ? \`
              <div class="case-controls">
                <input id="caseNoteInput" class="case-note-input" type="text" placeholder="\${caseRecord.status === 'CLOSED' ? 'Case is closed — no further updates allowed' : 'Add resolution or status note...'}" aria-label="Case action note" \${caseRecord.status === 'CLOSED' ? 'disabled' : ''} />
                <button class="btn btn-secondary" type="button" \${caseRecord.status === 'IN_PROGRESS' || caseRecord.status === 'RESOLVED' || caseRecord.status === 'CLOSED' ? 'disabled' : ''} onclick="updateTicketStatus('\${escapeHtml(caseRecord.id)}', 'IN_PROGRESS')">Start Work</button>
                <button class="btn btn-secondary" type="button" \${caseRecord.status === 'RESOLVED' || caseRecord.status === 'CLOSED' ? 'disabled' : ''} onclick="updateTicketStatus('\${escapeHtml(caseRecord.id)}', 'RESOLVED')">Mark Resolved</button>
                <button class="btn btn-secondary" type="button" \${caseRecord.status === 'CLOSED' ? 'disabled' : ''} onclick="updateTicketStatus('\${escapeHtml(caseRecord.id)}', 'CLOSED')">Close</button>
              </div>
              \${caseRecord.status === 'CLOSED' ? '<div class="callout" style="margin-top:8px;">This ticket is <strong>CLOSED</strong>. Workflow is complete and no further status updates are permitted.</div>' : ''}
              <div style="margin-top:16px;">
                <div class="section-heading-row" style="margin-bottom:6px;">
                  <div class="kv-label">Audit History (\${(caseRecord.history && caseRecord.history.length) || 0})</div>
                  \${copyBtn(JSON.stringify(caseRecord.history || [], null, 2), 'Audit History', 'Copy History')}
                </div>
                <table class="data-table">
                  <thead><tr><th>Time</th><th>Action</th><th>Actor</th><th>Note</th></tr></thead>
                  <tbody>\${historyRows}</tbody>
                </table>
              </div>
            \` : ''}
          </section>
        \`;
      } else if (activeTab === 'METADATA') {
        const rp = item.rawPayload || {};
        const varsObj = rp.variables || {};
        const varEntries = Object.entries(varsObj);
        const varRows = varEntries.length > 0
          ? varEntries.map(([k, v]) => \`<tr><td>\${escapeHtml(k)}</td><td>\${escapeHtml(String(v))}</td><td style="width:70px;">\${copyBtn(String(v), k, 'Copy')}</td></tr>\`).join('')
          : \`
              <tr><td>Drive</td><td>\${escapeHtml(item.drive)}</td><td>\${copyBtn(item.drive, 'Drive', 'Copy')}</td></tr>
              <tr><td>Folder</td><td>\${escapeHtml(item.folder)}</td><td>\${copyBtn(item.folder, 'Folder', 'Copy')}</td></tr>
              <tr><td>Operation</td><td>\${escapeHtml(item.operation)}</td><td>\${copyBtn(item.operation, 'Operation', 'Copy')}</td></tr>
              <tr><td>Symptom</td><td>\${escapeHtml(item.symptom)}</td><td>\${copyBtn(item.symptom, 'Symptom', 'Copy')}</td></tr>
              <tr><td>Email</td><td>\${escapeHtml(item.visitorEmail)}</td><td>\${copyBtn(item.visitorEmail, 'Email', 'Copy')}</td></tr>
              <tr><td>diag_result</td><td>\${escapeHtml(item.diagnosticResult)}</td><td>\${copyBtn(item.diagnosticResult, 'diag_result', 'Copy')}</td></tr>
              <tr><td>ticket_id</td><td class="tabular">\${escapeHtml(item.ticketId)}</td><td>\${copyBtn(item.ticketId, 'ticket_id', 'Copy')}</td></tr>
            \`;
        const ci = item.clientInfo || {};
        const locFull = [ci.city, ci.state, ci.country].filter(Boolean).join(', ') || 'N/A';

        body.innerHTML = \`
          <section class="flat-section">
            <div class="section-heading-row">
              <h3 class="section-heading">Comm100 Session &amp; Bot Identifiers</h3>
              \${copyBtn(JSON.stringify({ chatId: item.chatId, visitorId: item.visitorId, botId: rp.botId || rp.BotId, campaignId: rp.campaignId, intentId: rp.intentId || rp.IntentId, channel: rp.channel, event: item.event, question: rp.question || rp.originalQuestion }, null, 2), 'Comm100 IDs', 'Copy All IDs')}
            </div>
            <div class="kv-grid">
              \${renderKvCopyItem('Chat ID', item.chatId, 'Chat ID')}
              \${renderKvCopyItem('Visitor ID', item.visitorId, 'Visitor ID')}
              \${renderKvCopyItem('Bot ID', rp.botId || rp.BotId || (rp.chat && rp.chat.operators && rp.chat.operators[0] && rp.chat.operators[0].botId) || 'N/A', 'Bot ID')}
              \${renderKvCopyItem('Campaign / Intent ID', (rp.campaignId || 'N/A') + (rp.intentId || rp.IntentId ? ' · ' + (rp.intentId || rp.IntentId) : ''), 'Campaign & Intent ID')}
              \${renderKvCopyItem('Channel & Latest Event', (rp.channel || item.source) + ' · ' + item.event, 'Channel & Event')}
              \${renderKvCopyItem('Last Option / Question', rp.question || rp.originalQuestion || 'N/A', 'Last Question')}
            </div>
          </section>

          <section class="flat-section">
            <div class="section-heading-row">
              <h3 class="section-heading">Visitor Location, Network &amp; Device</h3>
              \${copyBtn(JSON.stringify(ci, null, 2), 'Location & Client Info', 'Copy Location JSON')}
            </div>
            <div class="kv-grid">
              \${renderKvCopyItem('City, State, Country', locFull, 'Location')}
              \${renderKvCopyItem('Public IP Address', ci.ip || 'N/A', 'IP Address')}
              \${renderKvCopyItem('Time Zone & Language', (ci.timeZone || 'N/A') + (ci.language ? ' · ' + ci.language : ''), 'Time Zone')}
              \${renderKvCopyItem('Browser & OS', (ci.browser || 'N/A') + (ci.operatingSystem ? ' · ' + ci.operatingSystem : ''), 'Browser & OS')}
              \${renderKvCopyItem('Screen & Activity', (ci.screenResolution || 'N/A') + (ci.durationSeconds !== undefined ? ' · ' + ci.durationSeconds + 's on site' : ''), 'Screen & Duration')}
              \${renderKvCopyItem('Visits & Chats', (ci.visits !== undefined ? ci.visits + ' visits' : 'N/A') + (ci.chats !== undefined ? ' · ' + ci.chats + ' chats' : ''), 'Visits & Chats')}
              \${renderKvCopyItem('Landing Page', ci.landingPage || 'N/A', 'Landing Page')}
              \${renderKvCopyItem('Referrer URL', ci.referrerUrl || 'N/A', 'Referrer URL')}
            </div>
          </section>

          <section class="flat-section">
            <div class="section-heading-row">
              <h3 class="section-heading">Captured Comm100 Variables (\${varEntries.length || 7})</h3>
              \${copyBtn(JSON.stringify(varsObj, null, 2), 'Comm100 Variables JSON', 'Copy All Variables')}
            </div>
            <table class="data-table">
              <thead><tr><th>Key</th><th>Value</th><th>Copy</th></tr></thead>
              <tbody>\${varRows}</tbody>
            </table>
          </section>
        \`;
      } else if (activeTab === 'WEB_HTTPS') {
        const webRows = calls.length > 0
          ? calls.map((c, idx) => {
              const hm = c.httpMeta || {};
              return \`
                <tr>
                  <td class="tabular">#\${idx + 1}</td>
                  <td class="tabular">\${escapeHtml(new Date(c.timestamp).toLocaleTimeString())}</td>
                  <td><span class="badge \${hm.protocol === 'https' ? 'badge-success' : 'badge-neutral'}">\${escapeHtml((hm.protocol || 'HTTP').toUpperCase())}</span></td>
                  <td>\${escapeHtml(c.method + ' ' + c.path)}</td>
                  <td>\${escapeHtml(hm.host || '${backendHost}')}</td>
                  <td class="tabular">\${escapeHtml(hm.clientIp || 'N/A')}</td>
                  <td class="tabular">\${escapeHtml(hm.cfRay || 'Direct')}</td>
                  <td><span class="badge \${c.statusCode >= 400 ? 'badge-danger' : 'badge-success'} tabular">\${c.statusCode}</span></td>
                  <td class="tabular">\${c.durationMs}ms</td>
                </tr>
              \`;
            }).join('')
          : '<tr><td colspan="9" style="color:var(--text-muted);">No web hits recorded for this chat yet.</td></tr>';

        const headerCards = calls.length > 0
          ? calls.map((c, idx) => {
              const hm = c.httpMeta || {};
              const headersText = hm.headers ? JSON.stringify(hm.headers, null, 2) : '{}';
              return \`
                <section class="flat-section">
                  <div class="section-heading-row">
                    <h3 class="section-heading">Hit #\${idx + 1}: \${escapeHtml(c.method)} \${escapeHtml(hm.fullUrl || c.path)}</h3>
                    <div style="display:flex; gap:6px; align-items:center;">
                      \${copyBtn(hm.fullUrl || c.path, 'Full URL', 'Copy URL')}
                      \${copyBtn(headersText, 'HTTPS Headers', 'Copy Headers')}
                    </div>
                  </div>
                  <div class="kv-grid" style="margin-bottom:10px;">
                    \${renderKvCopyItem('How Web Hit Happened', hm.ingressType || 'Express :3000', 'Ingress Path')}
                    \${renderKvCopyItem('Client IP & CF-Ray', (hm.clientIp || 'N/A') + (hm.cfRay ? ' · CF-Ray ' + hm.cfRay : ''), 'Client IP & CF-Ray')}
                  </div>
                  <pre class="payload-pre">\${escapeHtml(headersText)}</pre>
                </section>
              \`;
            }).join('')
          : '';

        body.innerHTML = \`
          <section class="flat-section">
            <div class="section-heading-row">
              <h3 class="section-heading">How Web Hitting &amp; HTTPS Tunneling Worked — Chat \${escapeHtml(item.chatId)}</h3>
              \${copyBtn(JSON.stringify(calls.map(c => ({ chatId: c.chatId, method: c.method, path: c.path, statusCode: c.statusCode, durationMs: c.durationMs, httpMeta: c.httpMeta })), null, 2), 'Chat HTTPS Logs', 'Copy Chat HTTPS Logs')}
            </div>
            <div class="pipeline-grid" style="margin-bottom:12px;">
              <div class="pipeline-step done"><span class="pipeline-step-num">1. Browser</span><span class="pipeline-step-title">Visitor Widget</span><span class="pipeline-step-sub">IP \${escapeHtml((item.clientInfo && item.clientInfo.ip) || 'N/A')}</span></div>
              <div class="pipeline-step done"><span class="pipeline-step-num">2. Comm100 Cloud</span><span class="pipeline-step-title">Bot / Webhooks</span><span class="pipeline-step-sub">${safeComm100Host}</span></div>
              <div class="pipeline-step done"><span class="pipeline-step-num">3. Cloudflare Edge</span><span class="pipeline-step-title">HTTPS TLS Tunnel</span><span class="pipeline-step-sub">trycloudflare.com</span></div>
              <div class="pipeline-step done"><span class="pipeline-step-num">4. Local Backend</span><span class="pipeline-step-title">${expressLabel}</span><span class="pipeline-step-sub">\${calls.length} hits handled</span></div>
              <div class="pipeline-step done"><span class="pipeline-step-num">5. PostgreSQL</span><span class="pipeline-step-title">Persisted</span><span class="pipeline-step-sub">tool_calls + events</span></div>
            </div>
            <table class="data-table">
              <thead><tr><th>#</th><th>Time</th><th>Proto</th><th>Endpoint</th><th>Host</th><th>Client IP</th><th>CF-Ray</th><th>Status</th><th>Latency</th></tr></thead>
              <tbody>\${webRows}</tbody>
            </table>
          </section>
          \${headerCards}
        \`;
      } else if (activeTab === 'TOOL_CALLS') {
        const callsHtml = calls.length > 0
          ? calls.map((c, idx) => {
              const aiCallSummary = buildToolCallAiSummary(c);
              const reqText = c.requestBody ? JSON.stringify(c.requestBody, null, 2) : (c.requestQuery ? JSON.stringify(c.requestQuery, null, 2) : '(empty)');
              const respText = typeof c.responseBody === 'string' ? c.responseBody : JSON.stringify(c.responseBody, null, 2);
              return \`
                <section class="flat-section">
                  <div class="section-heading-row">
                    <h3 class="section-heading">Call #\${idx + 1}: \${escapeHtml(c.method + ' ' + c.path)} — \${escapeHtml(c.toolName)}</h3>
                    <div style="display:flex; gap:6px; align-items:center;">
                      \${copyBtn(aiCallSummary, 'Call AI Summary', 'Copy AI Summary')}
                      <span class="badge \${c.statusCode >= 400 ? 'badge-danger' : 'badge-success'} tabular">HTTP \${c.statusCode} · \${c.durationMs}ms</span>
                    </div>
                  </div>
                  <div class="section-heading-row" style="margin-bottom:4px;">
                    <div class="kv-label">What Was Called (Input Parameters)</div>
                    \${copyBtn(reqText, 'Call Input', 'Copy Input')}
                  </div>
                  <pre class="payload-pre" style="margin-bottom:12px;">\${escapeHtml(reqText)}</pre>
                  <div class="section-heading-row" style="margin-bottom:4px;">
                    <div class="kv-label">What API Answered (HTTP \${c.statusCode} Response)</div>
                    \${copyBtn(respText, 'API Answer', 'Copy Answer')}
                  </div>
                  <pre class="payload-pre">\${escapeHtml(respText)}</pre>
                </section>
              \`;
            }).join('')
          : '<section class="flat-section"><div style="color:var(--text-muted);">No tool calls recorded for this chat yet.</div></section>';

        body.innerHTML = \`
          <section class="flat-section">
            <div class="section-heading-row">
              <h3 class="section-heading">API Calls Summary (Chat \${escapeHtml(item.chatId)}) — \${isChatDone ? ('Chat Done (' + calls.length + ' Calls)') : ('In Progress (' + calls.length + ' Calls So Far)')}</h3>
              \${copyBtn(JSON.stringify(calls, null, 2), 'Chat API Calls', 'Copy Chat Calls JSON')}
            </div>
            <div style="color:var(--text-secondary);">Total backend execution time: <strong>\${totalDurationMs}ms</strong>. Each card below separates <strong>What Was Called</strong> (endpoint &amp; parameters) from <strong>What API Answered</strong>.</div>
          </section>
          \${callsHtml}
        \`;
      } else {
        const transcriptLines = item.chatTranscript
          ? item.chatTranscript.split('⊙').filter(Boolean).map(line => '<div class="transcript-line">' + escapeHtml(line.trim()) + '</div>').join('')
          : '<div style="color:var(--text-muted);">No ChatEnded transcript received for this session yet.</div>';
        const dbs = currentDbStats || {};
        const counts = dbs.counts || {};
        const rawJsonStr = JSON.stringify(item.rawPayload, null, 2);

        body.innerHTML = \`
          <section class="flat-section">
            <div class="section-heading-row">
              <h3 class="section-heading">How PostgreSQL Stores This Chat</h3>
              \${copyBtn(JSON.stringify({ dbStats: dbs, chatId: item.chatId, ticketId: item.ticketId, toolCallsCount: calls.length }, null, 2), 'DB Storage Info', 'Copy DB Summary')}
            </div>
            <div class="kv-grid" style="margin-bottom:12px;">
              \${renderKvCopyItem('Primary Database', dbs.connected ? (dbs.database + ' (' + dbs.serverHost + ':' + dbs.serverPort + ')') : 'Disconnected (No Fallback)', 'Primary DB')}
              \${renderKvCopyItem('Remote EventsDB', dbs.eventsDbConnected ? ('Connected (' + (dbs.eventsDbLabel || '${safeEventsDbLabel}') + ' -> events)') : 'Disconnected', 'EventsDB')}
              \${renderKvCopyItem('Next Ticket Sequence', dbs.nextTicketNumber ? ('DRV-' + dbs.nextTicketNumber + ' (it_case_seq)') : 'N/A', 'Ticket Sequence')}
              \${renderKvCopyItem('Global Table Totals', 'sessions=' + (counts.chat_sessions ?? 0) + ' · calls=' + (counts.tool_calls ?? 0) + ' · cases=' + (counts.it_cases ?? 0) + ' · history=' + (counts.it_case_history ?? 0), 'DB Row Counts')}
            </div>
            <table class="data-table">
              <thead><tr><th>Table</th><th>Primary / Foreign Key</th><th>How This Chat Is Stored</th></tr></thead>
              <tbody>
                <tr><td><code>chat_sessions</code></td><td>PK <code>chat_id</code> = \${escapeHtml(item.chatId)}</td><td>1 upserted row holding SAML profile, drive/folder, verdict, <code>ticket_id=\${escapeHtml(item.ticketId)}</code>, transcript &amp; raw webhook JSON.</td></tr>
                <tr><td><code>tool_calls</code></td><td>FK* <code>chat_id</code> (indexed)</td><td>\${calls.length} chronological rows storing HTTP/HTTPS headers, URL, request/response JSON, latency &amp; DB trace.</td></tr>
                <tr><td><code>it_cases</code></td><td>PK <code>id</code> (<code>it_case_seq</code>)</td><td>\${caseRecord ? ('Ticket ' + escapeHtml(caseRecord.id) + ' (' + escapeHtml(caseRecord.status) + ') linked to this chat.') : (deflected ? '0 rows — chat deflected in Comm100 without raising a ticket.' : '0 rows — no ticket created.')}</td></tr>
                <tr><td><code>it_case_history</code></td><td>Enforced FK <code>case_id</code> CASCADE</td><td>\${caseRecord && caseRecord.history ? caseRecord.history.length + ' immutable audit rows.' : '0 rows.'}</td></tr>
              </tbody>
            </table>
          </section>

          <section class="flat-section">
            <div class="section-heading-row">
              <h3 class="section-heading">Chat Transcript</h3>
              \${item.chatTranscript ? copyBtn(item.chatTranscript.split('⊙').filter(Boolean).join('\\n'), 'Chat Transcript', 'Copy Transcript') : ''}
            </div>
            <div class="transcript-list">\${transcriptLines}</div>
          </section>

          <section class="flat-section" style="padding:0;">
            <div style="display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid var(--border-default); padding-right:12px;">
              <button class="disclosure-btn" type="button" style="border-bottom:none;" aria-expanded="\${rawExpanded}" onclick="toggleRawDisclosure()">
                <span>Raw Webhook Payload</span>
                <span>\${rawExpanded ? '▾' : '▸'}</span>
              </button>
              \${copyBtn(rawJsonStr, 'Raw Webhook JSON', 'Copy Raw JSON')}
            </div>
            \${rawExpanded ? '<div class="disclosure-body"><pre class="payload-pre">' + escapeHtml(rawJsonStr) + '</pre></div>' : ''}
          </section>
        \`;
      }
    }

    function exportFilteredList() {
      if (filteredLogs.length === 0) {
        showToast('No filtered sessions to export');
        return;
      }
      const headers = ['Employee', 'Email', 'Department', 'Drive', 'Folder', 'Operation', 'Verdict', 'Ticket ID', 'Chat ID', 'Timestamp'];
      const rows = filteredLogs.map(item => [
        item.visitorName || '',
        item.visitorEmail || '',
        item.department || '',
        item.drive || '',
        item.folder || '',
        item.operation || '',
        item.diagnosticResult || '',
        item.ticketId || '',
        item.chatId || '',
        item.timestamp || ''
      ]);
      const csvEscape = (v) => {
        const s = String(v).replace(/"/g, '""');
        return '"' + s + '"';
      };
      const csv = [headers.map(csvEscape).join(','), ...rows.map(r => r.map(csvEscape).join(','))].join('\\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'comm100-chats-' + navFilter.toLowerCase() + '.csv';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Exported ' + filteredLogs.length + ' filtered sessions');
    }

    function copySelectedAiSummary() {
      const item = filteredLogs.find(l => l.id === selectedLogId);
      if (!item) return;
      const caseRecord = getCaseForSession(item);
      const calls = getCallsForSession(item);
      copyText(buildSessionAiSummary(item, caseRecord, calls), 'AI Summary');
    }

    function copySelectedRaw() {
      const target = filteredLogs.find(l => l.id === selectedLogId);
      if (!target) return;
      copyText(JSON.stringify(target.rawPayload, null, 2), 'Raw JSON');
    }

    function exportSelectedJson() {
      const target = filteredLogs.find(l => l.id === selectedLogId);
      if (!target) return;
      const blob = new Blob([JSON.stringify(target, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'session-' + (target.ticketId !== 'N/A' ? target.ticketId : target.chatId) + '.json';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Exported JSON');
    }

    window.addEventListener('keydown', function(e) {
      if (e.key === 'Escape' && compactDrawerOpen) {
        closeCompactDrawer();
        return;
      }
      const tag = (e.target && e.target.tagName) || '';
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        e.preventDefault();
        document.getElementById('globalSearch').focus();
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        if (filteredLogs.length === 0) return;
        const idx = filteredLogs.findIndex(l => l.id === selectedLogId);
        const nextIdx = e.key === 'ArrowDown'
          ? Math.min(filteredLogs.length - 1, idx + 1)
          : Math.max(0, idx - 1);
        if (nextIdx !== idx) {
          e.preventDefault();
          selectSession(filteredLogs[nextIdx].id);
        }
      }
    });

    let simFormHydrated = false;
    let simStateCache = null;

    function updateSimStartLabel() {
      const n = Math.max(1, Number(document.getElementById('simSessions').value || 1));
      document.getElementById('simStartBtn').textContent = 'Start ' + n + ' Simulated Chat' + (n === 1 ? '' : 's');
    }

    function onSimModeChange() {
      const mode = document.getElementById('simMode').value;
      const cleanupEl = document.getElementById('simCleanup');
      if (mode === 'local-harness') {
        cleanupEl.checked = true;
      } else {
        cleanupEl.checked = false;
      }
    }

    function readSimConfigFromUi() {
      const scenarioVal = document.getElementById('simScenario').value;
      const mode = document.getElementById('simMode').value;
      return {
        mode: mode,
        headed: mode !== 'comm100-preview-headless',
        sessions: Number(document.getElementById('simSessions').value || 1),
        slowMoMs: Number(document.getElementById('simSlowMo').value || 150),
        paceMs: Number(document.getElementById('simPaceMs').value || 1000),
        concurrency: Number(document.getElementById('simConcurrency').value || 1),
        seed: Number(document.getElementById('simSeed').value || 4201),
        stopAfterErrors: Number(document.getElementById('simStopErrors').value || 3),
        targetUrl: document.getElementById('simTargetUrl').value.trim(),
        previewUrl: document.getElementById('simPreviewUrl').value.trim(),
        stepTimeoutMs: Number(document.getElementById('simStepTimeout').value || 15000),
        sessionTimeoutMs: Number(document.getElementById('simSessionTimeout').value || 90000),
        runBudgetMs: Number(document.getElementById('simRunBudget').value || 3600000),
        scenarioFilter: scenarioVal ? [scenarioVal] : [],
        recordVideo: document.getElementById('simRecordVideo').checked,
        captureScreenshots: document.getElementById('simScreenshots').checked,
        cleanup: document.getElementById('simCleanup').checked,
        confirmScale: document.getElementById('simConfirmScale').checked
      };
    }

    function renderSimRunsTable(runs) {
      document.getElementById('simRunsCount').textContent = runs.length;
      document.getElementById('navCountSimRuns').textContent = runs.length;
      const tbody = document.getElementById('simRunsTbody');
      if (!runs.length) {
        tbody.innerHTML = '<tr><td colspan="8" style="color:var(--text-muted); text-align:center; padding:16px;">No simulation runs yet. Configure above and click Start.</td></tr>';
        return;
      }
      tbody.innerHTML = runs.map(function(r) {
        const badgeCls = r.status === 'COMPLETED' ? 'badge-success' : (r.status === 'RUNNING' ? 'badge-info' : (r.status === 'PARTIAL' ? 'badge-warning' : 'badge-danger'));
        const canResume = r.status === 'ABORTED' || r.status === 'PARTIAL' || r.status === 'FAILED' || r.status.indexOf('STOPPED') === 0;
        const videoBtns = (r.videos || []).slice(0, 3).map(function(v, idx) {
          return '<button class="btn btn-secondary" type="button" onclick="openSimVideo(\\'' + escapeHtml(r.runId) + '\\', \\'' + escapeHtml(v) + '\\')">Video' + (r.videos.length > 1 ? ' ' + (idx + 1) : '') + '</button>';
        }).join(' ');
        const resumeBtn = canResume
          ? '<button class="btn btn-secondary" type="button" onclick="startSimRun(\\'' + escapeHtml(r.runId) + '\\')">Resume</button> '
          : '';
        const reportBtn = '<button class="btn btn-secondary" type="button" onclick="importSimRun(\\'' + escapeHtml(r.runId) + '\\')">Report</button> ';
        const jsonlBtn = r.hasJsonl
          ? '<button class="btn btn-secondary" type="button" onclick="openSimJsonl(\\'' + escapeHtml(r.runId) + '\\')">+ JSONL</button> '
          : '';
        const startedTime = r.startedAt ? new Date(r.startedAt).toLocaleTimeString() : 'N/A';
        return '<tr>' +
          '<td><code>' + escapeHtml(r.runId) + '</code></td>' +
          '<td>' + escapeHtml(r.mode) + '</td>' +
          '<td><span class="badge ' + badgeCls + '">' + escapeHtml(r.status) + '</span></td>' +
          '<td class="tabular">' + r.sessionsCompleted + '/' + r.sessionsPlanned + '</td>' +
          '<td class="tabular">' + r.stepsCaptured + '/' + r.stepsAttempted + '</td>' +
          '<td class="tabular">' + r.ambiguousCount + '</td>' +
          '<td class="tabular">' + escapeHtml(startedTime) + '</td>' +
          '<td style="display:flex; gap:4px; flex-wrap:wrap;">' + resumeBtn + reportBtn + jsonlBtn + videoBtns + '</td>' +
        '</tr>';
      }).join('');
    }

    async function loadPlaywrightState(manual) {
      try {
        const res = await fetch('/api/playwright/state', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        simStateCache = data;

        const dbCounts = (currentDbStats && currentDbStats.counts) || {};
        document.getElementById('simDbChip').textContent = 'DB: ' + (dbCounts.chat_sessions || 0) + ' chats · ' + (dbCounts.it_cases || 0) + ' cases';

        if (!simFormHydrated && data.config) {
          const c = data.config;
          document.getElementById('simSessions').value = c.sessions;
          document.getElementById('simSlowMo').value = c.slowMoMs;
          document.getElementById('simPaceMs').value = c.paceMs;
          document.getElementById('simMode').value = c.mode;
          document.getElementById('simConcurrency').value = String(c.concurrency);
          document.getElementById('simSeed').value = c.seed;
          document.getElementById('simStopErrors').value = c.stopAfterErrors;
          document.getElementById('simTargetUrl').value = c.targetUrl;
          document.getElementById('simPreviewUrl').value = c.previewUrl;
          document.getElementById('simStepTimeout').value = c.stepTimeoutMs;
          document.getElementById('simSessionTimeout').value = c.sessionTimeoutMs;
          document.getElementById('simRunBudget').value = c.runBudgetMs;
          document.getElementById('simRecordVideo').checked = c.recordVideo !== false;
          document.getElementById('simScreenshots').checked = Boolean(c.captureScreenshots);
          document.getElementById('simCleanup').checked = Boolean(c.cleanup);
          document.getElementById('simConfirmScale').checked = Boolean(c.confirmScale);

          const scenSel = document.getElementById('simScenario');
          scenSel.innerHTML = '<option value="">All Scenarios (Success + Errors)</option>' +
            (data.scenarios || []).map(function(s) {
              return '<option value="' + escapeHtml(s.scenarioId) + '">' + escapeHtml(s.scenarioId + ' — ' + s.category) + '</option>';
            }).join('');
          if (Array.isArray(c.scenarioFilter) && c.scenarioFilter.length > 0) {
            scenSel.value = c.scenarioFilter[0];
          }
          updateSimStartLabel();
          simFormHydrated = true;
        }

        const isRunning = Boolean(data.activeRun && data.activeRun.running);
        const badge = document.getElementById('simStatusBadge');
        badge.textContent = isRunning ? 'RUNNING' : 'READY';
        badge.className = 'badge ' + (isRunning ? 'badge-info' : 'badge-success');
        document.getElementById('simStartBtn').disabled = isRunning;
        document.getElementById('simStopBtn').style.display = isRunning ? 'inline-flex' : 'none';

        const logCard = document.getElementById('simLiveLogCard');
        if (isRunning && data.activeRun) {
          logCard.style.display = 'block';
          document.getElementById('simLivePid').textContent = 'PID ' + (data.activeRun.pid || '');
          document.getElementById('simLogPre').textContent = (data.activeRun.logs || []).join('\\n') || 'Starting Playwright...';
        } else if (!isRunning) {
          logCard.style.display = 'none';
        }

        renderSimRunsTable(data.runs || []);
        if (manual) showToast('Playwright state refreshed');
      } catch (err) {
        if (manual) showToast('Failed to load Playwright state');
      }
    }

    async function saveSimConfig() {
      const payload = readSimConfigFromUi();
      const res = await fetch('/api/playwright/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) showToast('Playwright config saved');
      else showToast(body.error || 'Failed to save config');
    }

    async function startSimRun(resumeRunId) {
      const payload = readSimConfigFromUi();
      if (resumeRunId) payload.resumeRunId = resumeRunId;
      const res = await fetch('/api/playwright/runs/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast((resumeRunId ? 'Resumed ' + resumeRunId : 'Started ' + payload.sessions + ' simulated chat(s)') + ' (PID ' + body.pid + ')');
        await loadPlaywrightState(false);
      } else {
        showToast(body.error || 'Failed to start Playwright run');
      }
    }

    async function stopSimRun() {
      const res = await fetch('/api/playwright/runs/stop', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      showToast(body.stopped ? 'Stopping Playwright run...' : 'No active run');
      await loadPlaywrightState(false);
    }

    async function clearDbFromUi() {
      if (!confirm('Clear all rows in chat_sessions, tool_calls, it_cases, it_case_history, and events (and reset DRV sequence to 1001)?')) return;
      const res = await fetch('/api/playwright/clear-db', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast('Database cleared (DRV sequence reset to 1001)');
        await loadData(false);
        await loadPlaywrightState(false);
      } else {
        showToast(body.error || 'Clear DB failed');
      }
    }

    async function importSimRun(runId) {
      const res = await fetch('/api/playwright/runs/' + encodeURIComponent(runId) + '/import', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(body.error || 'Import failed');
        return;
      }
      document.getElementById('simPreviewTitle').textContent = 'Qualification Report — ' + runId;
      document.getElementById('simPreviewBody').innerHTML = '<pre class="payload-pre">' + escapeHtml(JSON.stringify(body.summary, null, 2)) + '</pre>';
      document.getElementById('simPreviewCard').style.display = 'block';
      await loadPlaywrightState(false);
    }

    function openSimVideo(runId, filename) {
      const src = '/api/playwright/runs/' + encodeURIComponent(runId) + '/videos/' + encodeURIComponent(filename);
      document.getElementById('simPreviewTitle').textContent = 'Recording — ' + runId + ' (' + filename + ')';
      document.getElementById('simPreviewBody').innerHTML =
        '<div class="sim-video-wrap"><video controls autoplay style="width:100%; max-height:480px; background:#000;" src="' + src + '"></video></div>';
      document.getElementById('simPreviewCard').style.display = 'block';
    }

    async function openSimJsonl(runId) {
      const res = await fetch('/api/playwright/runs/' + encodeURIComponent(runId) + '/jsonl');
      const txt = await res.text();
      document.getElementById('simPreviewTitle').textContent = 'Captured Steps JSONL — ' + runId;
      document.getElementById('simPreviewBody').innerHTML =
        '<pre class="payload-pre" style="max-height:360px; overflow-y:auto;">' + escapeHtml(txt.slice(0, 32000)) + '</pre>';
      document.getElementById('simPreviewCard').style.display = 'block';
    }

    window.addEventListener('resize', applyLayoutGeometry);
    applyLayoutGeometry();
    loadData(false);
    loadPlaywrightState(false);
    setInterval(function() {
      loadData(false);
      if (navFilter === 'SIMULATE_CHATS') loadPlaywrightState(false);
    }, 3000);
  </script>
</body>
</html>`;
}
