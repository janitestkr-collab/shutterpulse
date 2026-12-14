import { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { verifyShutterVector, type VectorVerificationResult } from '@shutterpulse/crypto';
import { OFFICIAL_SHUTTER_VECTORS } from '@shutterpulse/crypto/vectors';
import { SHUTTER_NETWORKS } from '@shutterpulse/shared';
import type { AppTabId, TelemetryBundle } from './types';
import { loadTelemetryBundle, triggerLightweightProbe, type ProbeTriggerResult } from './lib/api';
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
  return 'light';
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
  const [probing, setProbing] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [probeFeedback, setProbeFeedback] = useState<ProbeTriggerResult | null>(null);

  // Official 18-vector suite state (shared with Header action on #workbench)
  const [vectorsRunning, setVectorsRunning] = useState(false);
  const [vectorResults, setVectorResults] = useState<VectorVerificationResult[] | null>(null);
  const [vectorTotalMs, setVectorTotalMs] = useState<number | null>(null);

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
    if (cooldownSec <= 0) return;
    const id = window.setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldownSec]);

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

  const handleRunProbe = useCallback(async () => {
    if (probing || cooldownSec > 0) return;
    setProbing(true);
    setProbeFeedback(null);
    const result = await triggerLightweightProbe();
    setProbeFeedback(result);
    setProbing(false);
    if (result.rateLimited && result.retryAfterSec > 0) {
      setCooldownSec(result.retryAfterSec);
    }
    if (result.ok) {
      setCooldownSec(60);
      await refreshTelemetry();
    }
  }, [probing, cooldownSec, refreshTelemetry]);

  const handleRunOfficialVectors = useCallback(() => {
    if (vectorsRunning) return;
    setVectorsRunning(true);
    window.setTimeout(() => {
      const started = performance.now();
      const results = OFFICIAL_SHUTTER_VECTORS.map((vec) => verifyShutterVector(vec));
      const elapsed = performance.now() - started;
      setVectorResults(results);
      setVectorTotalMs(elapsed);
      setVectorsRunning(false);
    }, 24);
  }, [vectorsRunning]);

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
  const vectorSummary =
    vectorResults && vectorTotalMs != null
      ? {
          passCount: vectorResults.filter((r) => r.pass).length,
          total: vectorResults.length,
          elapsedMs: vectorTotalMs,
        }
      : null;

  return (
    <div className="app-shell">
      <Header
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        openIncidentCount={openIncidentCount}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        loading={loading}
        onRefresh={refreshTelemetry}
        probing={probing}
        cooldownSec={cooldownSec}
        onRunProbe={handleRunProbe}
        vectorsRunning={vectorsRunning}
        vectorSummary={vectorSummary}
        onRunOfficialVectors={handleRunOfficialVectors}
      />

      <main className="main-content">
        <div key={activeTab} className="tab-panel-enter">
          {activeTab === 'pulse' && (
            <LiveSlaPulseTab
              bundle={bundle}
              loading={loading}
              probing={probing}
              cooldownSec={cooldownSec}
              probeFeedback={probeFeedback}
              onRefresh={refreshTelemetry}
              onRunProbe={handleRunProbe}
              onJumpToLedger={() => handleSelectTab('ledger')}
            />
          )}
          {activeTab === 'workbench' && (
            <BlsWorkbenchTab
              vectorsRunning={vectorsRunning}
              vectorResults={vectorResults}
              vectorTotalMs={vectorTotalMs}
              onRunOfficialVectors={handleRunOfficialVectors}
            />
          )}
          {activeTab === 'event-studio' && <EventStudioTab />}
          {activeTab === 'ledger' && <ReadinessLedgerTab bundle={bundle} />}
        </div>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>ShutterPulse independent monitor for Gnosis Chain and Chiado (Mainnet RPC-only)</span>
          <div className="footer-links">
            <a
              href={`${SHUTTER_NETWORKS.chiado.docsBase}/index.html`}
              target="_blank"
              rel="noreferrer"
              className="footer-link"
            >
              <span>Chiado Swagger Docs</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
            <a
              href={`https://gnosis-chiado.blockscout.com/address/${SHUTTER_NETWORKS.chiado.registryContract}`}
              target="_blank"
              rel="noreferrer"
              className="footer-link"
            >
              <span>Chiado Registry</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
            <a
              href={`https://gnosis.blockscout.com/address/${SHUTTER_NETWORKS.mainnet.signerAddress}`}
              target="_blank"
              rel="noreferrer"
              className="footer-link"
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
