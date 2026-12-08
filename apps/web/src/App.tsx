import { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { SHUTTER_NETWORKS } from '@shutterpulse/shared';
import type { AppTabId, TelemetryBundle } from './types';
import { loadTelemetryBundle } from './lib/api';
import { buildEmpiricalFallbackData } from './lib/fixtures';
import { Header } from './components/Header';
import { LiveSlaPulseTab } from './components/LiveSlaPulseTab';
import { BlsWorkbenchTab } from './components/BlsWorkbenchTab';
import { EventStudioTab } from './components/EventStudioTab';
import { ReadinessLedgerTab } from './components/ReadinessLedgerTab';

const VALID_TABS = new Set<AppTabId>(['pulse', 'workbench', 'event-studio', 'ledger']);

function readTabFromHash(): AppTabId {
  const raw = window.location.hash.replace(/^#/, '').trim() as AppTabId;
  return VALID_TABS.has(raw) ? raw : 'pulse';
}

function readInitialTheme(): 'dark' | 'light' {
  const attr = document.documentElement.dataset.theme;
  if (attr === 'light' || attr === 'dark') return attr;
  return 'dark';
}

function applyTheme(next: 'dark' | 'light') {
  document.documentElement.dataset.theme = next;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) meta.content = next;
  try {
    localStorage.setItem('shutterpulse-theme', next);
  } catch {
    // Ignore storage restriction
  }
}

export function App() {
  const [activeTab, setActiveTab] = useState<AppTabId>(() => readTabFromHash());
  const [theme, setTheme] = useState<'dark' | 'light'>(() => readInitialTheme());
  const [loading, setLoading] = useState(true);
  const [bundle, setBundle] = useState<TelemetryBundle>(() => {
    const initial = buildEmpiricalFallbackData();
    return {
      source: 'fallback',
      generatedAt: new Date().toISOString(),
      overview: initial.overview,
      history: initial.history,
      incidents: initial.incidents,
      errorNote: null,
    };
  });

  const refreshTelemetry = useCallback(async () => {
    setLoading(true);
    const next = await loadTelemetryBundle();
    setBundle(next);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshTelemetry();
  }, [refreshTelemetry]);

  useEffect(() => {
    const onHashChange = () => setActiveTab(readTabFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'shutterpulse-theme' && (e.newValue === 'light' || e.newValue === 'dark')) {
        setTheme(e.newValue);
        applyTheme(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  function handleSelectTab(tab: AppTabId) {
    if (tab === activeTab) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    setActiveTab(tab);
    const targetHash = `#${tab}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function handleToggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    applyTheme(next);
  }

  const openIncidentCount = bundle.incidents.incidents.filter((i) => i.status === 'open').length;

  return (
    <div className="app-shell">
      <Header
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        effectiveStatus={bundle.overview.effective_status}
        openIncidentCount={openIncidentCount}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />

      <main className="main-content">
        <div className="container">
          {activeTab === 'pulse' && (
            <LiveSlaPulseTab
              bundle={bundle}
              loading={loading}
              onRefresh={refreshTelemetry}
              onJumpToLedger={() => handleSelectTab('ledger')}
            />
          )}
          {activeTab === 'workbench' && <BlsWorkbenchTab />}
          {activeTab === 'event-studio' && <EventStudioTab />}
          {activeTab === 'ledger' && <ReadinessLedgerTab bundle={bundle} />}
        </div>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>
            ShutterPulse by Quiet Ledger · Zero-Cost Independent Monitor · Mainnet API Quota Protected (RPC-Only Monitoring)
          </span>
          <div className="footer-links">
            <a
              href={`${SHUTTER_NETWORKS.chiado.docsBase}/index.html`}
              target="_blank"
              rel="noreferrer"
              className="meta-item"
            >
              <span>Chiado Swagger Docs</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
            <a
              href={`https://gnosis-chiado.blockscout.com/address/${SHUTTER_NETWORKS.chiado.registryContract}`}
              target="_blank"
              rel="noreferrer"
              className="meta-item"
            >
              <span>Chiado Registry</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
            <a
              href={`https://gnosis.blockscout.com/address/${SHUTTER_NETWORKS.mainnet.signerAddress}`}
              target="_blank"
              rel="noreferrer"
              className="meta-item"
            >
              <span>Mainnet Signer</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
