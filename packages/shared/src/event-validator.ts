import { sanitizeErrorText } from './sanitize.js';

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface EventArgumentInput {
  name?: unknown;
  op?: unknown;
  number?: unknown;
  bytes?: unknown;
}

export interface EventTriggerCompileInput {
  contract?: unknown;
  eventSig?: unknown;
  arguments?: unknown;
}

export interface NormalizedEventArgument {
  name: string;
  op: 'lt' | 'lte' | 'eq' | 'gte' | 'gt';
  number?: string;
  bytes?: string;
}

export interface NormalizedEventTriggerRequest {
  contract: string;
  eventSig: string;
  arguments: NormalizedEventArgument[];
}

export interface ParsedEventParam {
  raw: string;
  type: string;
  canonicalType: string;
  indexed: boolean;
  name: string;
  offset: number; // 1..3 for indexed topics, 4+ for data slots
  isDynamic: boolean;
  isUnsupportedArray: boolean;
  isUnsupportedTupleOrStruct: boolean;
  orderFixed: boolean;
  fixedRaw: string;
}

export interface ParsedEventSignature {
  validSyntax: boolean;
  hasEventKeyword: boolean;
  name: string;
  params: ParsedEventParam[];
  canonicalTopic0Signature: string | null;
  fixedEventSig: string | null;
}

export interface ValidationIssue {
  code: string;
  severity: ValidationSeverity;
  field: string;
  message: string;
  suggestion?: string;
  autoFixed?: boolean;
}

export interface EventPreflightResult {
  valid: boolean;
  autoFixed: boolean;
  fixedValid: boolean;
  issues: ValidationIssue[];
  parsedSignature: ParsedEventSignature | null;
  fixedPayload: NormalizedEventTriggerRequest | null;
}

export interface ParsedShutterApiError {
  status_code: number | null;
  is_malformed_multi_json: boolean;
  chunk_count: number;
  chunks: unknown[];
  messages: string[];
  raw_excerpt: string;
}

const SOLIDITY_IDENT_RE = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/;
const HEX_ADDR_40_RE = /^[0-9a-fA-F]{40}$/;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const UINT256_OPS = new Set(['lt', 'lte', 'eq', 'gte', 'gt']);
const SYMBOL_OP_MAP: Record<string, 'lt' | 'lte' | 'eq' | 'gte' | 'gt'> = {
  '<': 'lt',
  '<=': 'lte',
  '=': 'eq',
  '==': 'eq',
  '===': 'eq',
  '>=': 'gte',
  '>': 'gt',
};
const MAX_UINT256 = (1n << 256n) - 1n;

const ELEMENTARY_TYPES = new Set<string>(['address', 'bool', 'string', 'bytes', 'uint', 'int']);
for (let bits = 8; bits <= 256; bits += 8) {
  ELEMENTARY_TYPES.add(`uint${bits}`);
  ELEMENTARY_TYPES.add(`int${bits}`);
}
for (let n = 1; n <= 32; n++) {
  ELEMENTARY_TYPES.add(`bytes${n}`);
}

function isElementaryType(token: string): boolean {
  return ELEMENTARY_TYPES.has(token);
}

function isArrayType(token: string): boolean {
  const m = token.match(/^(.+?)(\[\d*\])+$/);
  if (!m) return false;
  const base = m[1] ?? '';
  return isElementaryType(base) || base === 'tuple' || SOLIDITY_IDENT_RE.test(base);
}

function isSolidityTypeToken(token: string): boolean {
  return isElementaryType(token) || isArrayType(token) || token === 'tuple' || token.startsWith('(');
}

function canonicalizeType(typeName: string): string {
  if (typeName === 'uint') return 'uint256';
  if (typeName === 'int') return 'int256';
  return typeName;
}

function isDynamicType(canonicalType: string): boolean {
  return canonicalType === 'bytes' || canonicalType === 'string';
}

function splitTopLevelParams(paramList: string): string[] {
  const trimmed = paramList.trim();
  if (!trimmed) return [];
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0 || trimmed.endsWith(',')) {
    parts.push(current.trim());
  }
  return parts;
}

function bigintToMinimalEvenHex(n: bigint): string {
  if (n < 0n) {
    throw new Error('Negative integer cannot be converted to unsigned hex');
  }
  let h = n.toString(16);
  if (h.length % 2 === 1) h = '0' + h;
  return '0x' + h;
}

function normalizeHexBytes(raw: string): { valid: boolean; normalized: string | null; reason?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, normalized: null, reason: 'Empty hex value' };
  const hasPrefix = trimmed.startsWith('0x') || trimmed.startsWith('0X');
  const body = hasPrefix ? trimmed.slice(2) : trimmed;
  if (!/^[0-9a-fA-F]*$/.test(body)) {
    return { valid: false, normalized: null, reason: 'Contains non-hexadecimal characters' };
  }
  if (body.length === 0) {
    return { valid: true, normalized: '0x' };
  }
  const evenBody = body.length % 2 === 1 ? '0' + body : body;
  const isAlreadyStrict = hasPrefix && trimmed.startsWith('0x') && body.length % 2 === 0;
  return {
    valid: isAlreadyStrict,
    normalized: '0x' + evenBody.toLowerCase(),
    reason: !hasPrefix
      ? 'Missing 0x prefix'
      : body.length % 2 === 1
        ? 'Odd number of hex nibbles (must be even-length bytes)'
        : trimmed.startsWith('0X')
          ? 'Uppercase 0X prefix should be lowercase 0x'
          : undefined,
  };
}

/**
 * Parse and lint a Solidity event signature for Shutter Event-Trigger compilation.
 * Detects and auto-fixes invalid parameter/indexed ordering (including shutter-api README bug B3),
 * and proactively flags unsupported array and tuple/struct parameter types.
 */
export function parseEventSignature(rawSig: string): {
  parsed: ParsedEventSignature;
  issues: ValidationIssue[];
} {
  const issues: ValidationIssue[] = [];
  const trimmed = rawSig.trim();

  if (!trimmed) {
    issues.push({
      code: 'EMPTY_EVENT_SIG',
      severity: 'error',
      field: 'eventSig',
      message: 'Event signature is required.',
      suggestion: 'Example: event Transfer(address indexed from, address indexed to, uint256 amount)',
    });
    return {
      parsed: {
        validSyntax: false,
        hasEventKeyword: false,
        name: '',
        params: [],
        canonicalTopic0Signature: null,
        fixedEventSig: null,
      },
      issues,
    };
  }

  const sigMatch = trimmed.match(/^(event\s+)?([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(([\s\S]*)\)\s*;?$/);
  if (!sigMatch) {
    issues.push({
      code: 'INVALID_EVENT_SIG_SYNTAX',
      severity: 'error',
      field: 'eventSig',
      message: 'Could not parse Solidity event signature. Expected `event Name(type [indexed] arg, ...)`.',
      suggestion: 'event Transfer(address indexed from, address indexed to, uint256 amount)',
    });
    return {
      parsed: {
        validSyntax: false,
        hasEventKeyword: false,
        name: '',
        params: [],
        canonicalTopic0Signature: null,
        fixedEventSig: null,
      },
      issues,
    };
  }

  const hasEventKeyword = Boolean(sigMatch[1]);
  const eventName = sigMatch[2]!;
  const paramBody = sigMatch[3]!;
  const rawParams = splitTopLevelParams(paramBody);

  const params: ParsedEventParam[] = [];
  const seenNames = new Set<string>();
  let indexedCount = 0;
  let nonIndexedCount = 0;
  let anyOrderFixed = false;
  let hasSyntaxFailure = false;

  for (let idx = 0; idx < rawParams.length; idx++) {
    const raw = rawParams[idx]!;
    if (!raw) {
      hasSyntaxFailure = true;
      issues.push({
        code: 'EMPTY_EVENT_PARAM',
        severity: 'error',
        field: `eventSig.params[${idx}]`,
        message: 'Trailing or empty comma in event parameter list.',
      });
      continue;
    }

    // Check inline tuple syntax: e.g. `(uint256 a, address b) [indexed] order`
    if (raw.startsWith('(')) {
      const closeIdx = raw.lastIndexOf(')');
      if (closeIdx < 0) {
        hasSyntaxFailure = true;
        issues.push({
          code: 'UNCLOSED_TUPLE_PARAM',
          severity: 'error',
          field: `eventSig.params[${idx}]`,
          message: `Unclosed tuple in parameter "${raw}".`,
        });
        continue;
      }
      const tupleType = raw.slice(0, closeIdx + 1).trim();
      const rest = raw.slice(closeIdx + 1).trim();
      // Check if array of tuples e.g. `(uint256,address)[] orders`
      const arraySuffixMatch = rest.match(/^(\[\d*\])+\s*(.*)$/);
      const fullType = arraySuffixMatch ? tupleType + rest.slice(0, rest.length - (arraySuffixMatch[2]?.length ?? 0)).trim() : tupleType;
      const tailTokens = (arraySuffixMatch ? arraySuffixMatch[2] ?? '' : rest).trim().split(/\s+/).filter(Boolean);
      const indexed = tailTokens.includes('indexed');
      const name = tailTokens.filter((t) => t !== 'indexed')[0] ?? `tupleArg${idx}`;

      const offset = indexed ? 1 + indexedCount++ : 4 + nonIndexedCount++;
      params.push({
        raw,
        type: fullType,
        canonicalType: fullType,
        indexed,
        name,
        offset,
        isDynamic: true,
        isUnsupportedArray: Boolean(arraySuffixMatch),
        isUnsupportedTupleOrStruct: true,
        orderFixed: false,
        fixedRaw: `${fullType}${indexed ? ' indexed' : ''} ${name}`.trim(),
      });
      issues.push({
        code: 'UNSUPPORTED_STRUCT_OR_TUPLE',
        severity: 'error',
        field: `eventSig.params[${idx}]`,
        message: `Tuple/struct parameter "${raw}" is not supported by Shutter keyper event triggers.`,
        suggestion: 'Emit flat elementary Solidity fields (address, uint256, bytes32, bool, string, bytes) instead of tuples/structs.',
      });
      continue;
    }

    // Tokenize parameter (strip accidental memory/calldata modifiers? flag if present)
    const tokens = raw.split(/\s+/).filter(Boolean);
    const indexedPositions = tokens
      .map((t, i) => (t === 'indexed' ? i : -1))
      .filter((i) => i >= 0);

    if (indexedPositions.length > 1) {
      hasSyntaxFailure = true;
      issues.push({
        code: 'DUPLICATE_INDEXED_KEYWORD',
        severity: 'error',
        field: `eventSig.params[${idx}]`,
        message: `Duplicate "indexed" modifier in parameter "${raw}".`,
      });
      continue;
    }

    const indexed = indexedPositions.length === 1;
    const nonIndexedTokens = tokens.filter((t) => t !== 'indexed');

    let typeToken = '';
    let nameToken = '';
    let orderFixed = false;

    if (nonIndexedTokens.length === 1) {
      typeToken = nonIndexedTokens[0]!;
      nameToken = '';
      if (indexed && indexedPositions[0] === 0) {
        orderFixed = true;
      }
      issues.push({
        code: 'MISSING_PARAM_NAME',
        severity: 'warning',
        field: `eventSig.params[${idx}]`,
        message: `Parameter "${raw}" has no name; Shutter trigger arguments match parameters by name.`,
        suggestion: `Give the parameter an explicit name, e.g. "${typeToken}${indexed ? ' indexed' : ''} arg${idx}".`,
      });
    } else if (nonIndexedTokens.length === 2) {
      const [first, second] = nonIndexedTokens as [string, string];
      const firstIsType = isSolidityTypeToken(first);
      const secondIsType = isSolidityTypeToken(second);

      if (firstIsType && !secondIsType) {
        typeToken = first;
        nameToken = second;
        // Valid order is: [type, indexed, name] (indexed at pos 1) or [type, name]
        if (indexed && indexedPositions[0] !== 1) {
          orderFixed = true;
        }
      } else if (!firstIsType && secondIsType) {
        // Reversed type & name! Covers B3 README bug: "indexed from address" -> "address indexed from"
        typeToken = second;
        nameToken = first;
        orderFixed = true;
      } else if (firstIsType && secondIsType) {
        // Both look like types (e.g. `address bytes` - ambiguous, assume first is type)
        typeToken = first;
        nameToken = second;
        if (indexed && indexedPositions[0] !== 1) {
          orderFixed = true;
        }
      } else {
        // Neither is a standard elementary/array type -> likely custom struct type e.g. `Order order`
        typeToken = first;
        nameToken = second;
        if (indexed && indexedPositions[0] !== 1) {
          orderFixed = true;
        }
      }
    } else {
      hasSyntaxFailure = true;
      issues.push({
        code: 'UNPARSEABLE_EVENT_PARAM',
        severity: 'error',
        field: `eventSig.params[${idx}]`,
        message: `Unable to parse event parameter "${raw}". Expected "<type> [indexed] <name>".`,
      });
      continue;
    }

    const fixedRaw = nameToken
      ? `${typeToken}${indexed ? ' indexed' : ''} ${nameToken}`
      : `${typeToken}${indexed ? ' indexed' : ''}`;

    if (orderFixed) {
      anyOrderFixed = true;
      issues.push({
        code: 'INVALID_SOL_PARAM_ORDER',
        severity: 'error',
        field: `eventSig.params[${idx}]`,
        message: `Invalid Solidity parameter order "${raw}". Type must precede "indexed" and parameter name (shutter-api go-sigparser rejects this).`,
        suggestion: `Change "${raw}" to "${fixedRaw}"`,
        autoFixed: true,
      });
    }

    const unsupportedArray = isArrayType(typeToken);
    const unsupportedStruct = !isElementaryType(typeToken) && !unsupportedArray;

    if (unsupportedArray) {
      issues.push({
        code: 'UNSUPPORTED_ARRAY_TYPE',
        severity: 'error',
        field: `eventSig.params[${idx}]`,
        message: `Array parameter type "${typeToken}" is not supported by Shutter keyper event triggers.`,
        suggestion: 'Shutter keypers reject array predicates; filter on scalar elementary event parameters instead.',
      });
    } else if (unsupportedStruct) {
      issues.push({
        code: 'UNSUPPORTED_STRUCT_OR_TUPLE',
        severity: 'error',
        field: `eventSig.params[${idx}]`,
        message: `Struct/tuple or non-elementary type "${typeToken}" is not supported by Shutter keyper event triggers.`,
        suggestion: 'Use standard elementary Solidity types (address, uint256, bytes32, bool, bytes, string).',
      });
    }

    if (nameToken) {
      if (!SOLIDITY_IDENT_RE.test(nameToken)) {
        issues.push({
          code: 'INVALID_PARAM_NAME',
          severity: 'error',
          field: `eventSig.params[${idx}]`,
          message: `Invalid Solidity identifier "${nameToken}" in parameter "${raw}".`,
        });
      } else if (seenNames.has(nameToken)) {
        issues.push({
          code: 'DUPLICATE_PARAM_NAME',
          severity: 'error',
          field: `eventSig.params[${idx}]`,
          message: `Duplicate parameter name "${nameToken}" in event signature.`,
        });
      } else {
        seenNames.add(nameToken);
      }
    }

    const canonicalType = canonicalizeType(typeToken);
    const offset = indexed ? 1 + indexedCount++ : 4 + nonIndexedCount++;

    params.push({
      raw,
      type: typeToken,
      canonicalType,
      indexed,
      name: nameToken,
      offset,
      isDynamic: isDynamicType(canonicalType),
      isUnsupportedArray: unsupportedArray,
      isUnsupportedTupleOrStruct: unsupportedStruct,
      orderFixed,
      fixedRaw,
    });
  }

  if (indexedCount > 3) {
    issues.push({
      code: 'TOO_MANY_INDEXED_PARAMS',
      severity: 'error',
      field: 'eventSig',
      message: `Event declares ${indexedCount} indexed parameters, exceeding the EVM limit of 3 indexed topics.`,
      suggestion: 'Mark at most 3 parameters as indexed.',
    });
  }

  const fixedEventSig = hasSyntaxFailure
    ? null
    : `${hasEventKeyword ? 'event ' : ''}${eventName}(${params.map((p) => p.fixedRaw).join(', ')})`;

  const canonicalTopic0Signature = hasSyntaxFailure
    ? null
    : `${eventName}(${params.map((p) => p.canonicalType).join(',')})`;

  return {
    parsed: {
      validSyntax: !hasSyntaxFailure && !anyOrderFixed,
      hasEventKeyword,
      name: eventName,
      params,
      canonicalTopic0Signature,
      fixedEventSig,
    },
    issues,
  };
}

/**
 * Full deterministic preflight validator + auto-fixer for POST /api/event/compile_trigger_definition.
 */
export function validateEventTrigger(input: unknown): EventPreflightResult {
  const issues: ValidationIssue[] = [];

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    issues.push({
      code: 'INVALID_PAYLOAD',
      severity: 'error',
      field: 'root',
      message: 'Request body must be a JSON object with `contract`, `eventSig`, and `arguments`.',
    });
    return {
      valid: false,
      autoFixed: false,
      fixedValid: false,
      issues,
      parsedSignature: null,
      fixedPayload: null,
    };
  }

  const body = input as EventTriggerCompileInput;
  let anyAutoFixed = false;

  // 1. Validate contract address
  let fixedContract = '';
  if (typeof body.contract !== 'string' || !body.contract.trim()) {
    issues.push({
      code: 'MISSING_CONTRACT_ADDRESS',
      severity: 'error',
      field: 'contract',
      message: 'Contract address is required (20-byte 0x hex Ethereum address).',
    });
  } else {
    const trimmedContract = body.contract.trim();
    if (trimmedContract !== body.contract) {
      anyAutoFixed = true;
    }
    if (/^0x[0-9a-fA-F]{40}$/.test(trimmedContract)) {
      if (trimmedContract.toLowerCase() === ZERO_ADDRESS) {
        issues.push({
          code: 'CONTRACT_ZERO_ADDRESS',
          severity: 'error',
          field: 'contract',
          message: 'Contract address cannot be the zero address (0x0000...0000).',
        });
      } else {
        fixedContract = trimmedContract;
      }
    } else if (HEX_ADDR_40_RE.test(trimmedContract)) {
      fixedContract = '0x' + trimmedContract;
      if (fixedContract.toLowerCase() === ZERO_ADDRESS) {
        issues.push({
          code: 'CONTRACT_ZERO_ADDRESS',
          severity: 'error',
          field: 'contract',
          message: 'Contract address cannot be the zero address.',
        });
      } else {
        anyAutoFixed = true;
        issues.push({
          code: 'CONTRACT_MISSING_0X',
          severity: 'error',
          field: 'contract',
          message: 'Contract address is missing the leading "0x" prefix.',
          suggestion: `Use "${fixedContract}"`,
          autoFixed: true,
        });
      }
    } else {
      issues.push({
        code: 'INVALID_CONTRACT_ADDRESS',
        severity: 'error',
        field: 'contract',
        message: `Invalid Ethereum contract address "${trimmedContract}". Expected 0x followed by 40 hex characters.`,
      });
    }
  }

  // 2. Parse & validate eventSig
  const rawEventSig = typeof body.eventSig === 'string' ? body.eventSig : '';
  const { parsed, issues: sigIssues } = parseEventSignature(rawEventSig);
  issues.push(...sigIssues);
  if (sigIssues.some((i) => i.autoFixed)) {
    anyAutoFixed = true;
  }

  const paramByName = new Map<string, ParsedEventParam>();
  const paramByLowerName = new Map<string, ParsedEventParam>();
  for (const p of parsed.params) {
    if (p.name) {
      paramByName.set(p.name, p);
      paramByLowerName.set(p.name.toLowerCase(), p);
    }
  }

  // 3. Validate arguments
  const fixedArgs: NormalizedEventArgument[] = [];
  const rawArgs = body.arguments === undefined ? [] : body.arguments;

  if (!Array.isArray(rawArgs)) {
    issues.push({
      code: 'INVALID_ARGUMENTS_ARRAY',
      severity: 'error',
      field: 'arguments',
      message: '`arguments` must be an array of predicate objects.',
    });
  } else {
    const seenArgNames = new Set<string>();

    for (let i = 0; i < rawArgs.length; i++) {
      const fieldPrefix = `arguments[${i}]`;
      const rawArg = rawArgs[i];
      if (!rawArg || typeof rawArg !== 'object' || Array.isArray(rawArg)) {
        issues.push({
          code: 'INVALID_ARGUMENT_ITEM',
          severity: 'error',
          field: fieldPrefix,
          message: 'Each argument predicate must be an object `{ name, op, number|bytes }`.',
        });
        continue;
      }

      const arg = rawArg as EventArgumentInput;
      const rawName = typeof arg.name === 'string' ? arg.name.trim() : '';

      if (!rawName) {
        issues.push({
          code: 'MISSING_ARGUMENT_NAME',
          severity: 'error',
          field: `${fieldPrefix}.name`,
          message: 'Predicate `name` is required and must match a named parameter in `eventSig`.',
        });
        continue;
      }

      let matchedParam = paramByName.get(rawName);
      let resolvedName = rawName;
      if (!matchedParam) {
        const ciMatch = paramByLowerName.get(rawName.toLowerCase());
        if (ciMatch) {
          matchedParam = ciMatch;
          resolvedName = ciMatch.name;
          anyAutoFixed = true;
          issues.push({
            code: 'ARGUMENT_NAME_CASE_MISMATCH',
            severity: 'error',
            field: `${fieldPrefix}.name`,
            message: `Argument "${rawName}" does not match exact case of event parameter "${ciMatch.name}".`,
            suggestion: `Use "${ciMatch.name}"`,
            autoFixed: true,
          });
        } else {
          issues.push({
            code: 'UNKNOWN_ARGUMENT_NAME',
            severity: 'error',
            field: `${fieldPrefix}.name`,
            message: `Argument "${rawName}" is not defined in event signature.`,
            suggestion:
              parsed.params.length > 0
                ? `Valid parameter names: ${parsed.params.map((p) => p.name).filter(Boolean).join(', ')}`
                : undefined,
          });
          continue;
        }
      }

      if (seenArgNames.has(resolvedName)) {
        issues.push({
          code: 'DUPLICATE_ARGUMENT_NAME',
          severity: 'error',
          field: `${fieldPrefix}.name`,
          message: `Argument "${resolvedName}" was defined more than once (shutter-api rejects duplicate predicates).`,
        });
        continue;
      }
      seenArgNames.add(resolvedName);

      // Detect JSON numeric literal `"number": 25433` (B3 README pitfall!)
      let coercedNumberStr: string | undefined;
      if (typeof arg.number === 'number' || typeof arg.number === 'bigint') {
        if (typeof arg.number === 'number' && (!Number.isFinite(arg.number) || !Number.isInteger(arg.number))) {
          issues.push({
            code: 'INVALID_NUMBER_VALUE',
            severity: 'error',
            field: `${fieldPrefix}.number`,
            message: `Numeric value ${String(arg.number)} must be a non-negative integer decimal string.`,
          });
        } else {
          coercedNumberStr = String(arg.number);
          anyAutoFixed = true;
          issues.push({
            code: 'NUMBER_LITERAL_NOT_STRING',
            severity: 'error',
            field: `${fieldPrefix}.number`,
            message: `Shutter API requires "number" to be a decimal string ("${coercedNumberStr}"), not a JSON number literal (${coercedNumberStr}).`,
            suggestion: `Change "number": ${coercedNumberStr} to "number": "${coercedNumberStr}"`,
            autoFixed: true,
          });
        }
      } else if (typeof arg.number === 'string' && arg.number.trim() !== '') {
        coercedNumberStr = arg.number.trim();
      } else if (arg.number !== undefined && arg.number !== '') {
        issues.push({
          code: 'INVALID_NUMBER_TYPE',
          severity: 'error',
          field: `${fieldPrefix}.number`,
          message: '`number` must be a decimal string (e.g. "25433").',
        });
      }

      const rawBytesStr = typeof arg.bytes === 'string' && arg.bytes.trim() !== '' ? arg.bytes.trim() : undefined;
      if (arg.bytes !== undefined && typeof arg.bytes !== 'string') {
        issues.push({
          code: 'INVALID_BYTES_TYPE',
          severity: 'error',
          field: `${fieldPrefix}.bytes`,
          message: '`bytes` must be a 0x-prefixed hex string.',
        });
      }

      const rawOp = typeof arg.op === 'string' ? arg.op.trim() : '';
      let normalizedOp = rawOp.toLowerCase();
      if (SYMBOL_OP_MAP[normalizedOp]) {
        const mapped = SYMBOL_OP_MAP[normalizedOp]!;
        anyAutoFixed = true;
        issues.push({
          code: 'SYMBOL_OPERATOR_NOT_ALLOWED',
          severity: 'error',
          field: `${fieldPrefix}.op`,
          message: `Operator "${rawOp}" must use Shutter keyword "${mapped}".`,
          suggestion: `Change "op": "${rawOp}" to "op": "${mapped}"`,
          autoFixed: true,
        });
        normalizedOp = mapped;
      } else if (rawOp && rawOp !== normalizedOp) {
        anyAutoFixed = true;
        issues.push({
          code: 'UPPERCASE_OPERATOR',
          severity: 'warning',
          field: `${fieldPrefix}.op`,
          message: `Operator "${rawOp}" should be lowercase "${normalizedOp}".`,
          autoFixed: true,
        });
      }

      // Case A: Indexed parameter (topic1..topic3)
      if (matchedParam.indexed) {
        let finalOp: 'eq' = 'eq';
        if (normalizedOp !== 'eq') {
          anyAutoFixed = true;
          issues.push({
            code: 'INDEXED_INVALID_OP',
            severity: 'error',
            field: `${fieldPrefix}.op`,
            message: `Indexed parameter "${resolvedName}" (${matchedParam.type}) only supports operator "eq" (got "${rawOp || '(missing)'}").`,
            suggestion: 'Use "op": "eq" for indexed topics.',
            autoFixed: true,
          });
          finalOp = 'eq';
        }

        let finalBytes: string | null = null;
        if (rawBytesStr !== undefined) {
          const hexCheck = normalizeHexBytes(rawBytesStr);
          if (!hexCheck.normalized) {
            issues.push({
              code: 'INVALID_HEX_BYTES',
              severity: 'error',
              field: `${fieldPrefix}.bytes`,
              message: `Invalid hex in \`bytes\` for indexed parameter "${resolvedName}": ${hexCheck.reason}.`,
            });
          } else {
            if (!hexCheck.valid) {
              anyAutoFixed = true;
              issues.push({
                code: 'NORMALIZED_HEX_BYTES',
                severity: 'error',
                field: `${fieldPrefix}.bytes`,
                message: `Hex value "${rawBytesStr}" for "${resolvedName}" needs normalization: ${hexCheck.reason}.`,
                suggestion: `Use "${hexCheck.normalized}"`,
                autoFixed: true,
              });
            }
            finalBytes = hexCheck.normalized;
          }
          if (coercedNumberStr !== undefined) {
            anyAutoFixed = true;
            issues.push({
              code: 'INDEXED_EXTRA_NUMBER_FIELD',
              severity: 'warning',
              field: `${fieldPrefix}.number`,
              message: `Indexed parameter "${resolvedName}" ignores "number" when "bytes" is present; remove "number".`,
              autoFixed: true,
            });
          }
        } else if (coercedNumberStr !== undefined) {
          if (/^\d+$/.test(coercedNumberStr)) {
            const hexVal = bigintToMinimalEvenHex(BigInt(coercedNumberStr));
            finalBytes = hexVal;
            anyAutoFixed = true;
            issues.push({
              code: 'INDEXED_USES_NUMBER',
              severity: 'error',
              field: `${fieldPrefix}.bytes`,
              message: `Indexed parameter "${resolvedName}" requires "bytes" (0x hex), NOT "number" (shutter-api decodes topics via hexutil.Decode).`,
              suggestion: `Replace "number": "${coercedNumberStr}" with "bytes": "${hexVal}"`,
              autoFixed: true,
            });
          } else {
            issues.push({
              code: 'INDEXED_USES_NUMBER',
              severity: 'error',
              field: `${fieldPrefix}.bytes`,
              message: `Indexed parameter "${resolvedName}" requires "bytes" (0x hex), not "number".`,
            });
          }
        } else {
          issues.push({
            code: 'MISSING_BYTES_VALUE',
            severity: 'error',
            field: `${fieldPrefix}.bytes`,
            message: `Indexed parameter "${resolvedName}" requires a 0x hex value in "bytes".`,
          });
        }

        if (finalBytes && matchedParam.isDynamic && finalBytes.length !== 66) {
          issues.push({
            code: 'INDEXED_DYNAMIC_NEEDS_KECCAK',
            severity: 'warning',
            field: `${fieldPrefix}.bytes`,
            message: `Indexed dynamic type "${matchedParam.type}" is stored as keccak256(value) (32 bytes / 66 chars with 0x) in Ethereum logs.`,
            suggestion: 'Ensure "bytes" is the 32-byte keccak256 hash of the string/bytes value.',
          });
        }

        if (finalBytes) {
          fixedArgs.push({ name: resolvedName, op: finalOp, bytes: finalBytes });
        }
        continue;
      }

      // Case B: Non-indexed uint256 (or Solidity alias `uint`)
      if (matchedParam.canonicalType === 'uint256') {
        let finalOp: 'lt' | 'lte' | 'eq' | 'gte' | 'gt' | null = null;
        if (UINT256_OPS.has(normalizedOp)) {
          finalOp = normalizedOp as 'lt' | 'lte' | 'eq' | 'gte' | 'gt';
        } else {
          issues.push({
            code: 'INVALID_UINT256_OP',
            severity: 'error',
            field: `${fieldPrefix}.op`,
            message: `Invalid operator "${rawOp || '(missing)'}" for uint256 parameter "${resolvedName}". Allowed: lt, lte, eq, gte, gt.`,
            suggestion: 'Use one of: "lt", "lte", "eq", "gte", "gt".',
          });
        }

        let finalNumber: string | null = null;
        if (coercedNumberStr !== undefined) {
          if (!/^\d+$/.test(coercedNumberStr)) {
            issues.push({
              code: 'INVALID_DECIMAL_NUMBER',
              severity: 'error',
              field: `${fieldPrefix}.number`,
              message: `Value "${coercedNumberStr}" for uint256 "${resolvedName}" is not a valid unsigned decimal integer string.`,
            });
          } else {
            const bigVal = BigInt(coercedNumberStr);
            if (bigVal > MAX_UINT256) {
              issues.push({
                code: 'UINT256_OVERFLOW',
                severity: 'error',
                field: `${fieldPrefix}.number`,
                message: `Value for "${resolvedName}" exceeds uint256 maximum (2^256 - 1).`,
              });
            } else {
              finalNumber = bigVal.toString(10);
            }
          }
          if (rawBytesStr !== undefined) {
            anyAutoFixed = true;
            issues.push({
              code: 'UINT256_EXTRA_BYTES_FIELD',
              severity: 'warning',
              field: `${fieldPrefix}.bytes`,
              message: `Non-indexed uint256 "${resolvedName}" uses "number"; remove redundant "bytes".`,
              autoFixed: true,
            });
          }
        } else if (rawBytesStr !== undefined) {
          const hexCheck = normalizeHexBytes(rawBytesStr);
          if (hexCheck.normalized && hexCheck.normalized !== '0x') {
            const bigVal = BigInt(hexCheck.normalized);
            if (bigVal <= MAX_UINT256) {
              finalNumber = bigVal.toString(10);
              anyAutoFixed = true;
              issues.push({
                code: 'UINT256_USES_BYTES',
                severity: 'error',
                field: `${fieldPrefix}.number`,
                message: `Non-indexed uint256 "${resolvedName}" requires decimal string in "number", not "bytes".`,
                suggestion: `Replace "bytes": "${rawBytesStr}" with "number": "${finalNumber}"`,
                autoFixed: true,
              });
            } else {
              issues.push({
                code: 'UINT256_OVERFLOW',
                severity: 'error',
                field: `${fieldPrefix}.bytes`,
                message: `Hex value for "${resolvedName}" exceeds uint256 range.`,
              });
            }
          } else {
            issues.push({
              code: 'UINT256_USES_BYTES',
              severity: 'error',
              field: `${fieldPrefix}.number`,
              message: `Non-indexed uint256 "${resolvedName}" requires a decimal string in "number".`,
            });
          }
        } else {
          issues.push({
            code: 'MISSING_NUMBER_VALUE',
            severity: 'error',
            field: `${fieldPrefix}.number`,
            message: `Non-indexed uint256 parameter "${resolvedName}" requires a decimal string in "number".`,
          });
        }

        if (finalOp && finalNumber !== null) {
          fixedArgs.push({ name: resolvedName, op: finalOp, number: finalNumber });
        }
        continue;
      }

      // Case C: Non-indexed non-uint256 (address, bool, bytesN, bytes, string, uint8..uint248, int*)
      let finalOp: 'eq' = 'eq';
      if (normalizedOp !== 'eq') {
        anyAutoFixed = true;
        issues.push({
          code: 'NON_UINT256_INVALID_OP',
          severity: 'error',
          field: `${fieldPrefix}.op`,
          message: `Non-indexed parameter "${resolvedName}" of type "${matchedParam.type}" only supports "op": "eq" (Shutter API only allows lt/lte/gt/gte on uint256).`,
          suggestion: 'Use "op": "eq" with 0x-encoded "bytes".',
          autoFixed: true,
        });
        finalOp = 'eq';
      }

      let finalBytes: string | null = null;
      if (rawBytesStr !== undefined) {
        const hexCheck = normalizeHexBytes(rawBytesStr);
        if (!hexCheck.normalized) {
          issues.push({
            code: 'INVALID_HEX_BYTES',
            severity: 'error',
            field: `${fieldPrefix}.bytes`,
            message: `Invalid hex in \`bytes\` for "${resolvedName}": ${hexCheck.reason}.`,
          });
        } else {
          if (!hexCheck.valid) {
            anyAutoFixed = true;
            issues.push({
              code: 'NORMALIZED_HEX_BYTES',
              severity: 'error',
              field: `${fieldPrefix}.bytes`,
              message: `Hex value "${rawBytesStr}" for "${resolvedName}" needs normalization: ${hexCheck.reason}.`,
              suggestion: `Use "${hexCheck.normalized}"`,
              autoFixed: true,
            });
          }
          finalBytes = hexCheck.normalized;
        }
      } else if (coercedNumberStr !== undefined && /^\d+$/.test(coercedNumberStr)) {
        finalBytes = bigintToMinimalEvenHex(BigInt(coercedNumberStr));
        anyAutoFixed = true;
        issues.push({
          code: 'NON_UINT256_USES_NUMBER',
          severity: 'error',
          field: `${fieldPrefix}.bytes`,
          message: `Non-indexed "${matchedParam.type}" parameter "${resolvedName}" requires "bytes" (0x hex), not "number" (only uint256 accepts "number").`,
          suggestion: `Use "bytes": "${finalBytes}"`,
          autoFixed: true,
        });
      } else {
        issues.push({
          code: 'MISSING_BYTES_VALUE',
          severity: 'error',
          field: `${fieldPrefix}.bytes`,
          message: `Parameter "${resolvedName}" (${matchedParam.type}) requires a 0x hex string in "bytes".`,
        });
      }

      if (finalBytes) {
        fixedArgs.push({ name: resolvedName, op: finalOp, bytes: finalBytes });
      }
    }
  }

  const hasErrors = issues.some((i) => i.severity === 'error');
  const hasUnfixableErrors = issues.some((i) => i.severity === 'error' && !i.autoFixed);

  const fixedPayload: NormalizedEventTriggerRequest | null =
    fixedContract && parsed.fixedEventSig
      ? {
          contract: fixedContract,
          eventSig: parsed.fixedEventSig,
          arguments: fixedArgs,
        }
      : null;

  return {
    valid: !hasErrors,
    autoFixed: anyAutoFixed,
    fixedValid: Boolean(fixedPayload) && !hasUnfixableErrors,
    issues,
    parsedSignature: parsed,
    fixedPayload,
  };
}

/**
 * Safely parse Shutter API error responses — INCLUDING shutter-api's known B2 bug
 * where HTTP 400 returns concatenated multi-JSON bodies like:
 *   [{"error":"..."}]{"description":"...","metadata":"..."}{"description":"..."}
 * NEVER throws on malformed JSON, HTML error pages, or empty bodies.
 */
export function parseShutterApiError(rawBody: string, statusCode: number | null = null): ParsedShutterApiError {
  const chunks: unknown[] = [];
  const text = typeof rawBody === 'string' ? rawBody : String(rawBody ?? '');

  let i = 0;
  const len = text.length;

  while (i < len) {
    // Skip whitespace
    while (i < len && /\s/.test(text[i]!)) i++;
    if (i >= len) break;

    const startChar = text[i]!;
    if (startChar !== '{' && startChar !== '[') {
      // Non-JSON leading text (e.g. HTML 502 page or plain text) -> advance to next '{' or '[' or break
      const nextObj = text.indexOf('{', i + 1);
      const nextArr = text.indexOf('[', i + 1);
      const next =
        nextObj >= 0 && nextArr >= 0
          ? Math.min(nextObj, nextArr)
          : Math.max(nextObj, nextArr);
      if (next < 0) break;
      i = next;
      continue;
    }

    // Scan balanced JSON object/array respecting string literals & escapes
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;

    for (let j = i; j < len; j++) {
      const ch = text[j]!;
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
      } else if (ch === '{' || ch === '[') {
        depth++;
      } else if (ch === '}' || ch === ']') {
        depth--;
        if (depth === 0) {
          end = j + 1;
          break;
        }
      }
    }

    if (end < 0) {
      // Truncated/unclosed JSON chunk
      break;
    }

    const slice = text.slice(i, end);
    try {
      chunks.push(JSON.parse(slice));
      i = end;
    } catch {
      // Malformed slice: move forward by 1 to avoid infinite loop
      i++;
    }
  }

  const messages: string[] = [];
  const pushMsg = (raw: string) => {
    const clean = sanitizeErrorText(raw);
    if (clean && !messages.includes(clean)) {
      messages.push(clean);
    }
  };

  for (const chunk of chunks) {
    if (Array.isArray(chunk)) {
      for (const item of chunk) {
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          if (typeof rec.error === 'string') pushMsg(rec.error);
          else if (typeof rec.description === 'string') {
            pushMsg(
              typeof rec.metadata === 'string' && rec.metadata
                ? `${rec.description}: ${rec.metadata}`
                : rec.description,
            );
          }
        } else if (typeof item === 'string') {
          pushMsg(item);
        }
      }
    } else if (chunk && typeof chunk === 'object') {
      const rec = chunk as Record<string, unknown>;
      if (typeof rec.description === 'string') {
        pushMsg(
          typeof rec.metadata === 'string' && rec.metadata
            ? `${rec.description}: ${rec.metadata}`
            : rec.description,
        );
      } else if (typeof rec.message === 'string') {
        pushMsg(rec.message);
      } else if (typeof rec.error === 'string') {
        pushMsg(rec.error);
      }
    }
  }

  if (messages.length === 0) {
    const fallback = sanitizeErrorText(text);
    if (fallback) messages.push(fallback);
  }

  return {
    status_code: statusCode,
    is_malformed_multi_json: chunks.length > 1,
    chunk_count: chunks.length,
    chunks,
    messages,
    raw_excerpt: sanitizeErrorText(text) ?? '',
  };
}
