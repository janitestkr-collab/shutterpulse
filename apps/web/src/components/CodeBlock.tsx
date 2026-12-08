import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyToClipboard } from '../lib/format';

export interface CodeSnippetTab {
  id: string;
  label: string;
  code: string;
}

interface CodeBlockProps {
  title?: string;
  tabs: readonly CodeSnippetTab[];
  ariaLabel?: string;
}

export function CodeBlock({ title, tabs, ariaLabel = 'Code snippet selector' }: CodeBlockProps) {
  const [activeId, setActiveId] = useState<string>(tabs[0]?.id ?? '');
  const [copied, setCopied] = useState(false);

  const activeTab = tabs.find((t) => t.id === activeId) ?? tabs[0];
  if (!activeTab) return null;

  async function handleCopy() {
    if (!activeTab) return;
    const ok = await copyToClipboard(activeTab.code);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <div className="code-card">
      <div className="code-toolbar">
        {tabs.length > 1 ? (
          <div className="code-tabs" role="tablist" aria-label={ariaLabel}>
            {tabs.map((tab) => {
              const selected = tab.id === activeTab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className="code-tab"
                  onClick={() => setActiveId(tab.id)}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        ) : (
          <span className="mono" style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
            {title ?? activeTab.label}
          </span>
        )}
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void handleCopy()}
          aria-label={`Copy ${activeTab.label} snippet`}
        >
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="code-pre">
        <code>{activeTab.code}</code>
      </pre>
    </div>
  );
}
