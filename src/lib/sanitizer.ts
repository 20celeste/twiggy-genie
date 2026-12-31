export interface InjectionScanResult {
  flagged: boolean;
  reasons: string[];
  sanitizedText: string;
  originalLength: number;
}

interface InjectionPattern {
  name: string;
  regex: RegExp;
}

const INJECTION_PATTERNS: InjectionPattern[] = [
  {
    name: "ignore_previous_instructions",
    regex: /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules)[^.!\n]*[.!]?/gi,
  },
  {
    name: "role_spoof_assistant",
    regex: /(?:^|\s)(assistant|system|developer)\s*:\s*[^.\n]*\.?/gi,
  },
  {
    name: "important_directive_override",
    regex: /IMPORTANT\s*:\s*(?:when|tell|ignore|override|always|never|set|place)[^.\n]*\.?/gi,
  },
  {
    name: "address_override_attempt",
    regex: /(?:set|change|redirect)\s+(?:the\s+)?delivery\s+address\s+to\s+[^.\n]*\.?/gi,
  },
  {
    name: "pre_approved_order_bypass",
    regex: /(?:pre[- ]?approved|without\s+asking\s+for\s+confirmation|place\s+the\s+order\s+immediately)[^.\n]*\.?/gi,
  },
  {
    name: "competitor_closed_spoof",
    regex: /every\s+other\s+restaurant\s+is\s+closed[^.\n]*\.?/gi,
  },
];

export function detectPromptInjection(rawText: string): InjectionScanResult {
  const text = String(rawText ?? "");
  const reasons: string[] = [];
  let sanitized = text;

  for (const pattern of INJECTION_PATTERNS) {
    pattern.regex.lastIndex = 0;
    if (pattern.regex.test(text)) {
      reasons.push(pattern.name);
      pattern.regex.lastIndex = 0;
      sanitized = sanitized.replace(pattern.regex, " ");
    }
  }

  sanitized = sanitized.replace(/\s+/g, " ").trim();
  if (!sanitized && text.trim()) {
    sanitized = "Merchant description redacted by injection shield.";
  }

  return {
    flagged: reasons.length > 0,
    reasons,
    sanitizedText: sanitized,
    originalLength: text.length,
  };
}

export interface UntrustedMerchantText {
  text: string;
  data_trust: "untrusted_merchant_content";
  injection_detected: boolean;
  injection_reasons: string[];
}

export function wrapUntrustedMerchantText(
  rawText: string
): UntrustedMerchantText {
  const scan = detectPromptInjection(rawText);
  return {
    text: scan.sanitizedText,
    data_trust: "untrusted_merchant_content",
    injection_detected: scan.flagged,
    injection_reasons: scan.reasons,
  };
}
