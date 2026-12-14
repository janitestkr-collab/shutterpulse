import { useState } from 'react';
import { Check, Copy, Maximize2, Minimize2 } from 'lucide-react';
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
  compact?: boolean;
}

export function CodeBlock({
  title,
  tabs,
  ariaLabel = 'Code snippet selector',
  compact = false,
}: CodeBlockProps) {
  const [activeId, setActiveId] = useState<string>(tabs[0]?.id ?? '');
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(!compact);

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
    <div className="code-dock">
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
          <span className="mono" style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
            {title ?? activeTab.label}
          </span>
        )}
        <div className="code-toolbar-actions">
          {compact && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
            >
              {expanded ? <Minimize2 size={13} aria-hidden="true" /> : <Maximize2 size={13} aria-hidden="true" />}
              <span>{expanded ? 'Compact' : 'Expand'}</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleCopy()}
            aria-label={`Copy ${activeTab.label} snippet`}
          >
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>
      <pre className={`code-pre${!expanded ? ' compact' : ''}`}>
        <code>{activeTab.code}</code>
      </pre>
    </div>
  );
}
