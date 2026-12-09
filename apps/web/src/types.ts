import type {
  ApiResponse,
  CanaryRunRecord,
  EndpointProbe,
  EventPreflightResult,
  HistoryResponseData,
  IncidentRecord,
  IncidentsResponseData,
  KnownBugRecord,
  NormalizedEventTriggerRequest,
  OverviewResponseData,
  ParsedShutterApiError,
  PulseSnapshot,
  ServiceStatus,
  SignerBalanceSnapshot,
  SlaCumulativeSummary,
  SlaDailyRollupBucket,
  SlaExportDataset,
  SlaSummary24h,
  ValidationIssue,
} from '@shutterpulse/shared';

export type {
  ApiResponse,
  CanaryRunRecord,
  EndpointProbe,
  EventPreflightResult,
  HistoryResponseData,
  IncidentRecord,
  IncidentsResponseData,
  KnownBugRecord,
  NormalizedEventTriggerRequest,
  OverviewResponseData,
  ParsedShutterApiError,
  PulseSnapshot,
  ServiceStatus,
  SignerBalanceSnapshot,
  SlaCumulativeSummary,
  SlaDailyRollupBucket,
  SlaExportDataset,
  SlaSummary24h,
  ValidationIssue,
};

export type AppTabId = 'pulse' | 'workbench' | 'event-studio' | 'ledger';

export interface EventPreflightRequestBody {
  contract?: unknown;
  eventSig?: unknown;
  arguments?: unknown;
  compile?: boolean;
  useAutoFixed?: boolean;
}

export interface LiveCompileResult {
  attempted: boolean;
  network: 'chiado';
  used_auto_fixed: boolean;
  ok: boolean;
  status_code: number;
  latency_ms: number;
  trigger_definition: string | null;
  parsed_error: ParsedShutterApiError | null;
}

export interface EventPreflightResponseData {
  validation: EventPreflightResult;
  compile_result: LiveCompileResult | null;
}

export interface ProbeNowResponseData {
  snapshot: PulseSnapshot;
  incident_changed: boolean;
}

export type TelemetrySourceMode = 'live' | 'fallback';

export interface TelemetryBundle {
  source: TelemetrySourceMode;
  generatedAt: string;
  overview: OverviewResponseData;
  history: HistoryResponseData;
  incidents: IncidentsResponseData;
  errorNote: string | null;
}
