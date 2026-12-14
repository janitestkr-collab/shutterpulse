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
  const resolvedIcon =
    icon ??
    (withDot
      ? tone === 'ok'
        ? 'check'
        : tone === 'warn'
          ? 'warn'
          : tone === 'err'
            ? 'err'
            : undefined
      : undefined);

  return (
    <span className={`badge badge-${tone}`}>
      {resolvedIcon === 'check' && <CheckCircle2 size={13} strokeWidth={2} aria-hidden="true" />}
      {resolvedIcon === 'warn' && <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />}
      {resolvedIcon === 'err' && <XCircle size={13} strokeWidth={2} aria-hidden="true" />}
      {resolvedIcon === 'info' && <Info size={13} strokeWidth={2} aria-hidden="true" />}
      {resolvedIcon === 'shield' && <ShieldAlert size={13} strokeWidth={2} aria-hidden="true" />}
      {resolvedIcon === 'unknown' && <HelpCircle size={13} strokeWidth={2} aria-hidden="true" />}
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
        headline: 'Shutter API reachable with active key-release degradation',
      };
    case 'outage':
      return {
        tone: 'err',
        label: 'Outage',
        headline: 'Shutter API core endpoint unavailable',
      };
    default:
      return {
        tone: 'neutral',
        label: 'Awaiting Telemetry',
        headline: 'Awaiting initial telemetry probe',
      };
  }
}
