import { AlertTriangle, CheckCircle2, HelpCircle, Info, ShieldAlert, XCircle } from 'lucide-react';
import type { ServiceStatus } from '../types';

export type BadgeTone = 'ok' | 'warn' | 'err' | 'info' | 'neutral';

interface StatusBadgeProps {
  tone: BadgeTone;
  label: string;
  withDot?: boolean;
  icon?: 'check' | 'warn' | 'err' | 'info' | 'unknown' | 'shield';
}

export function StatusBadge({ tone, label, withDot = false, icon }: StatusBadgeProps) {
  return (
    <span className={`badge badge-${tone}`}>
      {withDot && <span className={`status-dot ${tone === 'info' ? 'neutral' : tone}`} aria-hidden="true" />}
      {icon === 'check' && <CheckCircle2 size={14} strokeWidth={2} aria-hidden="true" />}
      {icon === 'warn' && <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />}
      {icon === 'err' && <XCircle size={14} strokeWidth={2} aria-hidden="true" />}
      {icon === 'info' && <Info size={14} strokeWidth={2} aria-hidden="true" />}
      {icon === 'shield' && <ShieldAlert size={14} strokeWidth={2} aria-hidden="true" />}
      {icon === 'unknown' && <HelpCircle size={14} strokeWidth={2} aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}

export function serviceStatusMeta(status: ServiceStatus): {
  tone: BadgeTone;
  label: string;
  headline: string;
} {
  switch (status) {
    case 'operational':
      return {
        tone: 'ok',
        label: 'Operational',
        headline: 'Shutter API & Chiado Keypers Operational',
      };
    case 'degraded':
      return {
        tone: 'warn',
        label: 'Degraded',
        headline: 'Shutter API Reachable — Active Key-Release Degradation',
      };
    case 'outage':
      return {
        tone: 'err',
        label: 'Outage',
        headline: 'Shutter API Core Endpoint Unavailable',
      };
    default:
      return {
        tone: 'neutral',
        label: 'Awaiting Telemetry',
        headline: 'Awaiting Initial Telemetry Probe',
      };
  }
}
