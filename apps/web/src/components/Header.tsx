import { useEffect, useRef } from 'react';
import { Activity, BookCheck, Code2, Lock, Moon, Sun } from 'lucide-react';
import type { AppTabId, ServiceStatus } from '../types';
import { StatusBadge, serviceStatusMeta } from './StatusBadge';

interface HeaderProps {
  activeTab: AppTabId;
  onSelectTab: (tab: AppTabId) => void;
  effectiveStatus: ServiceStatus;
  openIncidentCount: number;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

const NAV_ITEMS: ReadonlyArray<{
  id: AppTabId;
  label: string;
  icon: typeof Activity;
}> = [
  { id: 'pulse', label: 'Live SLA Pulse', icon: Activity },
  { id: 'workbench', label: 'BLS12-381 Workbench', icon: Lock },
  { id: 'event-studio', label: 'Event-Trigger Studio', icon: Code2 },
  { id: 'ledger', label: 'Production Readiness Ledger', icon: BookCheck },
];

export function Header({
  activeTab,
  onSelectTab,
  effectiveStatus,
  openIncidentCount,
  theme,
  onToggleTheme,
}: HeaderProps) {
  const statusInfo = serviceStatusMeta(effectiveStatus);
  const activeTabRef = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    activeTabRef.current?.scrollIntoView({
      block: 'nearest',
      inline: 'center',
      behavior: 'instant',
    });
  }, [activeTab]);

  return (
    <header className="site-header">
      <div className="container">
        <div className="header-top">
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="8.5" stroke="var(--accent-ink)" strokeWidth="1.75" />
                <path
                  d="M12 3.5L16.8 9.8M20.5 12L14.2 16.8M12 20.5L7.2 14.2M3.5 12L9.8 7.2"
                  stroke="var(--ok-dot)"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
                <circle cx="12" cy="12" r="2.2" fill="var(--ink-primary)" />
              </svg>
            </div>
            <div className="brand-text">
              <span className="brand-name">ShutterPulse</span>
              <span className="brand-scope">Shutter API Telemetry &amp; BLS12-381 Workbench</span>
            </div>
          </div>

          <div className="header-actions">
            <StatusBadge tone={statusInfo.tone} label={statusInfo.label} withDot />
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {theme === 'dark' ? (
                <Sun size={16} strokeWidth={1.9} aria-hidden="true" />
              ) : (
                <Moon size={16} strokeWidth={1.9} aria-hidden="true" />
              )}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>

        <nav className="nav-tabs-wrap" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <a
                key={item.id}
                ref={isActive ? activeTabRef : undefined}
                href={`#${item.id}`}
                className="nav-tab"
                aria-current={isActive ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  onSelectTab(item.id);
                }}
              >
                <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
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
    </header>
  );
}
