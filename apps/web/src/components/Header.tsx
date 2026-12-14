import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, Download, Moon, Play, RefreshCw, Sun } from 'lucide-react';
import type { AppTabId } from '../types';
import { getSlaExportUrl } from '../lib/api';
import { formatExactMs } from '../lib/format';

interface HeaderProps {
  activeTab: AppTabId;
  onSelectTab: (tab: AppTabId) => void;
  openIncidentCount: number;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  /* Pulse contextual controls */
  loading: boolean;
  onRefresh: () => Promise<void>;
  probing: boolean;
  cooldownSec: number;
  onRunProbe: () => Promise<void>;
  /* Workbench contextual controls */
  vectorsRunning: boolean;
  vectorSummary: { passCount: number; total: number; elapsedMs: number } | null;
  onRunOfficialVectors: () => void;
}

const NAV_ITEMS: ReadonlyArray<{
  id: AppTabId;
  label: string;
}> = [
  { id: 'pulse', label: 'Live Pulse' },
  { id: 'workbench', label: 'BLS12-381 Lab' },
  { id: 'event-studio', label: 'Event Studio' },
  { id: 'ledger', label: 'Readiness Ledger' },
];

export function Header({
  activeTab,
  onSelectTab,
  openIncidentCount,
  theme,
  onToggleTheme,
  loading,
  onRefresh,
  probing,
  cooldownSec,
  onRunProbe,
  vectorsRunning,
  vectorSummary,
  onRunOfficialVectors,
}: HeaderProps) {
  const navRef = useRef<HTMLElement | null>(null);
  const activeTabRef = useRef<HTMLAnchorElement | null>(null);
  const exportMenuRef = useRef<HTMLDetailsElement | null>(null);
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });

  const updateScrollEdges = useCallback(() => {
    const el = navRef.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setScrollEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    activeTabRef.current?.scrollIntoView({
      block: 'nearest',
      inline: 'center',
      behavior: 'instant',
    });
    updateScrollEdges();
  }, [activeTab, updateScrollEdges]);

  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    updateScrollEdges();
    const onResize = () => updateScrollEdges();
    window.addEventListener('resize', onResize);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateScrollEdges);
      observer.observe(el);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
    };
  }, [updateScrollEdges]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const menu = exportMenuRef.current;
      if (menu && menu.open && !menu.contains(e.target as Node)) {
        menu.open = false;
      }
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, []);

  return (
    <header className="site-header">
      <div className="container">
        <div className="header-bar">
          <div className="header-left">
            <a
              href="#pulse"
              className="brand-lockup"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                onSelectTab('pulse');
              }}
            >
              <span className="brand-mark" aria-hidden="true">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                  <circle cx="12" cy="12" r="9.25" stroke="currentColor" strokeWidth="1.7" />
                  <path
                    d="M12 2.75L15.4 9.2M20 7.4L14.8 11.4M20 16.6L13.1 14.5M12 21.25L8.6 14.8M4 16.6L9.2 12.6M4 7.4L10.9 9.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
              <span className="brand-name">ShutterPulse</span>
              {activeTab === 'workbench' && (
                <span className="brand-tag">[31.88 KB pure-JS]</span>
              )}
            </a>

            <div
              className="nav-tabs-shell"
              data-can-scroll-left={scrollEdges.left ? 'true' : 'false'}
              data-can-scroll-right={scrollEdges.right ? 'true' : 'false'}
            >
              <nav
                ref={navRef}
                className="nav-tabs-wrap"
                aria-label="Primary navigation"
                onScroll={updateScrollEdges}
              >
                {NAV_ITEMS.map((item) => {
                  const isActive = activeTab === item.id;
                  return (
                    <a
                      key={item.id}
                      ref={isActive ? activeTabRef : undefined}
                      href={`#${item.id}`}
                      className="nav-tab"
                      aria-current={isActive ? 'page' : undefined}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                          return;
                        }
                        e.preventDefault();
                        onSelectTab(item.id);
                      }}
                    >
                      <span>{item.label}</span>
                      {item.id === 'ledger' && openIncidentCount > 0 && (
                        <span className="tab-count" aria-label={`${openIncidentCount} open incidents`}>
                          {openIncidentCount}
                        </span>
                      )}
                    </a>
                  );
                })}
              </nav>
            </div>
          </div>

          <div className="header-actions">
            {activeTab === 'pulse' && (
              <>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => void onRefresh()}
                  disabled={loading}
                  aria-label="Refresh telemetry"
                  title="Refresh telemetry"
                >
                  <RefreshCw size={15} strokeWidth={1.9} aria-hidden="true" />
                  <span className="sr-only">Refresh</span>
                </button>

                <details ref={exportMenuRef} className="export-menu">
                  <summary className="btn">
                    <span>Export SLA</span>
                    <ChevronDown size={14} aria-hidden="true" />
                  </summary>
                  <div className="export-dropdown" role="menu" aria-label="Export SLA formats">
                    <a
                      href={getSlaExportUrl('csv')}
                      download="shutterpulse-sla-export.csv"
                      className="export-item"
                      role="menuitem"
                    >
                      <span>Download CSV</span>
                      <Download size={13} aria-hidden="true" />
                    </a>
                    <a
                      href={getSlaExportUrl('json')}
                      download="shutterpulse-sla-export.json"
                      className="export-item"
                      role="menuitem"
                    >
                      <span>Download JSON</span>
                      <Download size={13} aria-hidden="true" />
                    </a>
                  </div>
                </details>

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void onRunProbe()}
                  disabled={probing || cooldownSec > 0}
                  aria-label="Run Live Probe"
                >
                  <Play size={13} aria-hidden="true" />
                  <span>
                    {probing
                      ? 'Probing...'
                      : cooldownSec > 0
                        ? `Wait ${cooldownSec}s`
                        : 'Run Live Probe'}
                  </span>
                </button>
              </>
            )}

            {activeTab === 'workbench' && (
              <>
                <button
                  type="button"
                  className="btn"
                  onClick={onRunOfficialVectors}
                  disabled={vectorsRunning}
                >
                  <span>
                    {vectorsRunning ? 'Running 18 Vectors...' : 'Run 18 Official SDK Vectors'}
                  </span>
                </button>
                {vectorSummary && (
                  <span
                    className={`badge ${vectorSummary.passCount === vectorSummary.total ? 'badge-ok' : 'badge-err'} tabular`}
                  >
                    <CheckCircle2 size={13} aria-hidden="true" />
                    <span>
                      {vectorSummary.passCount}/{vectorSummary.total} PASS ({formatExactMs(vectorSummary.elapsedMs)})
                    </span>
                  </span>
                )}
              </>
            )}

            <button
              type="button"
              className="icon-btn"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {theme === 'dark' ? (
                <Sun size={15} strokeWidth={1.9} aria-hidden="true" />
              ) : (
                <Moon size={15} strokeWidth={1.9} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
