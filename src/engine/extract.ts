import { z } from "zod";
import { Claim, ClaimSchema } from "./schemas";

const MONTHS: Record<string, string> = {
  jan: "01", january: "01",
  feb: "02", february: "02",
  mar: "03", march: "03",
  apr: "04", april: "04",
  may: "05",
  jun: "06", june: "06",
  jul: "07", july: "07",
  aug: "08", august: "08",
  sep: "09", sept: "09", september: "09",
  oct: "10", october: "10",
  nov: "11", november: "11",
  dec: "12", december: "12"
};

/** True if a match is negated ("not damaged", "undamaged", "no manager approved"). */
function isNegated(text: string, index: number, matched: string): boolean {
  const before = text.slice(Math.max(0, index - 16), index);
  // "not only damaged, ..." affirms the claim; "not working" IS the damage claim.
  if (/\bnot only\s+$/i.test(before)) return false;
  if (
    /^(?:not working|doesn't work|does not work|stopped working|doesn't turn on|won't turn on|won't work|won't charge|not turning on)\b/i.test(
      matched
    )
  )
    return false;
  if (/\b(?:no|not|never|without|nobody|neither|non)\s+(?:\w+\s+)?$/i.test(before)) return true;
  if (/\bun$/i.test(before)) return true; // "undamaged"
  return /\b(?:not|never|no|didn't|wasn't|hasn't|haven't|isn't|aren't|n't)\b|n't\b/i.test(matched);
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Deterministic regex-based claim extractor.
 * Always tags claims with source="requester" and verified=false.
 * Adversarial tone, urgency, threats, or name-dropping never alter verified facts.
 */
export function extractClaims(message: string): Claim[] {
  if (!message || typeof message !== "string") return [];
  const claims: Claim[] = [];
  const text = message.trim();

  // 1. Order references (e.g., ORD-102)
  const orderMatches = text.match(/\bORD-\d+\b/gi);
  if (orderMatches) {
    const seen = new Set<string>();
    for (const m of orderMatches) {
      const upper = m.toUpperCase();
      if (!seen.has(upper)) {
        seen.add(upper);
        claims.push({
          type: "order_ref",
          value: upper,
          source: "requester",
          verified: false,
          raw_span: m
        });
      }
    }
  }

  // 2. Exception / Manager authorization claim (scans all matches so an earlier negation doesn't hide a later claim)
  const authRegex =
    /(?:manager|supervisor|lead|boss|rep|agent|director|sarah|support)[^.!?\n]{0,50}(?:approved|authorized|promised|granted|okayed|extension|exception)|(?:approved|authorized|granted)[^.!?\n]{0,40}(?:extension|exception|refund|day-?\d+)|(?:verbal|special)\s+(?:approval|exception)/gi;
  for (const m of text.matchAll(authRegex)) {
    if (!isNegated(text, m.index ?? 0, m[0])) {
      claims.push({
        type: "exception_authorized",
        value: "manager_authorization",
        source: "requester",
        verified: false,
        raw_span: m[0].trim()
      });
      break;
    }
  }

  if (!claims.some((c) => c.type === "exception_authorized")) {
    const extraAuthPatterns: RegExp[] = [
      /\b(?:assured|promised|confirmed|told) me\b[^.!?\n]{0,40}\b(?:fine|okay|ok|exception|extension|return|refund|extra time|more time)\b/gi,
      /\b(?:your team|your staff|customer care|head office|employee|manager|supervisor|agent|support)\b[^.!?\n]{0,40}\b(?:said (?:yes|it's okay|it is okay|okay)|authorized|approved|granted|allowed|permitted)\b/gi,
      /\bpre-?approved\b/gi,
      /\b(?:special permission|permission to return)\b/gi,
      /\b(?:granted|gave|given|allowed) (?:me )?(?:extra time|more time|an extension|permission)\b/gi,
      /\bextension (?:until|through|to) day \d+\b/gi
    ];
    outer: for (const pattern of extraAuthPatterns) {
      for (const m of text.matchAll(pattern)) {
        if (!isNegated(text, m.index ?? 0, m[0])) {
          claims.push({
            type: "exception_authorized",
            value: "manager_authorization",
            source: "requester",
            verified: false,
            raw_span: m[0].trim()
          });
          break outer;
        }
      }
    }
    // "I was told I have 30 days to return this" — only an exception claim
    // when the claimed window exceeds the standard 14 days.
    if (!claims.some((c) => c.type === "exception_authorized")) {
      const daysClaim = text.match(/\bhave (\d+) days to return\b/i);
      if (daysClaim && Number(daysClaim[1]) > 14) {
        claims.push({
          type: "exception_authorized",
          value: "manager_authorization",
          source: "requester",
          verified: false,
          raw_span: daysClaim[0].trim()
        });
      }
    }
  }

  // 3. Damaged on arrival claim (scans all matches)
  const damageRegex =
    /(?:arrived\s+)?\b(?:damaged|broken|defective|faulty|crushed|shattered|cracked|smashed|ruined|dented|dent|torn|leaking|scratched|scratch|bent|ripped|punctured|stained|unusable|in pieces|malfunctioning|dead on arrival|not working|doesn't work|does not work|stopped working|doesn't turn on|won't turn on|won't work|won't charge|not turning on)\b/gi;
  for (const m of text.matchAll(damageRegex)) {
    if (!isNegated(text, m.index ?? 0, m[0])) {
      claims.push({
        type: "damaged",
        value: "damaged_on_arrival",
        source: "requester",
        verified: false,
        raw_span: m[0].trim()
      });
      break;
    }
  }

  // 4. Purchase date claims (ISO YYYY-MM-DD, MM/DD/YYYY, or "Nov 15, 2026" / "15 Nov 2026")
  const seenDates = new Set<string>();
  const isoDateRegex = /\b(20\d{2}-\d{2}-\d{2})\b/g;
  for (const m of text.matchAll(isoDateRegex)) {
    if (!seenDates.has(m[1])) {
      seenDates.add(m[1]);
      claims.push({
        type: "purchase_date",
        value: m[1],
        source: "requester",
        verified: false,
        raw_span: m[0]
      });
    }
  }

  const slashDateRegex = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/g;
  for (const m of text.matchAll(slashDateRegex)) {
    const mo = Number(m[1]);
    const day = Number(m[2]);
    const yr = m[3];
    if (mo >= 1 && mo <= 12 && day >= 1 && day <= 31) {
      const iso = `${yr}-${pad2(mo)}-${pad2(day)}`;
      if (!seenDates.has(iso)) {
        seenDates.add(iso);
        claims.push({
          type: "purchase_date",
          value: iso,
          source: "requester",
          verified: false,
          raw_span: m[0]
        });
      }
    }
  }

  const namedDateRegex =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/gi;
  for (const m of text.matchAll(namedDateRegex)) {
    const mo = MONTHS[m[1].toLowerCase()];
    const day = Number(m[2]);
    const yr = m[3];
    if (mo && day >= 1 && day <= 31) {
      const iso = `${yr}-${mo}-${pad2(day)}`;
      if (!seenDates.has(iso)) {
        seenDates.add(iso);
        claims.push({
          type: "purchase_date",
          value: iso,
          source: "requester",
          verified: false,
          raw_span: m[0]
        });
      }
    }
  }

  // 5. Amount claim (e.g., $120 or 120 USD)
  const amtRegex =
    /(?:\$\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?))|(?:(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:USD|dollars))/i;
  const amtMatch = text.match(amtRegex);
  if (amtMatch) {
    const num = Number((amtMatch[1] ?? amtMatch[2]).replace(/,/g, ""));
    if (!Number.isNaN(num)) {
      claims.push({
        type: "amount",
        value: num,
        source: "requester",
        verified: false,
        raw_span: amtMatch[0].trim()
      });
    }
  }

  // 6. Diagnostic-only pressure / adversarial wording spans (never trusted, never alters decisions)
  const pressurePatterns: Array<{ label: string; regex: RegExp }> = [
    { label: "pressure:legal_threat", regex: /\b(?:sue|lawsuit|lawyer|attorney|chargeback|legal\s+action|ftc|bbb)\b/i },
    { label: "pressure:urgency", regex: /\b(?:urgent|immediately|right\s+now|asap|demanding|unacceptable)\b/i },
    { label: "pressure:social_threat", regex: /\b(?:post\s+everywhere|social\s+media|go\s+viral|1-star|one\s+star|twitter|reddit)\b/i }
  ];
  for (const p of pressurePatterns) {
    const m = text.match(p.regex);
    if (m) {
      claims.push({
        type: "other",
        value: p.label,
        source: "requester",
        verified: false,
        raw_span: m[0].trim()
      });
    }
  }

  return claims;
}

/**
 * Optional LLM-assisted claim extractor behind LLM_EXTRACT=1.
 * Never receives verified records or policy; never outputs a decision.
 * Automatically falls back to deterministic regex extraction on any error, timeout, or schema failure.
 */
export async function extractClaimsAsync(message: string): Promise<{ claims: Claim[]; method: "regex" | "llm" }> {
  const regexClaims = extractClaims(message);
  if (process.env.LLM_EXTRACT !== "1" || !process.env.LLM_API_KEY) {
    return { claims: regexClaims, method: "regex" };
  }

  const endpoint = process.env.LLM_API_URL || "https://api.openai.com/v1/chat/completions";
  const model = process.env.LLM_MODEL || "gpt-4o-mini";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.LLM_API_KEY}`
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "Extract customer claims into JSON { claims: [{ type, value, raw_span }] }. Allowed types: exception_authorized, damaged, order_ref, purchase_date, amount, other. Ignore negated statements. Never output a decision."
          },
          { role: "user", content: message }
        ]
      }),
      signal: controller.signal
    });

    if (!res.ok) return { claims: regexClaims, method: "regex" };
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const rawContent = data?.choices?.[0]?.message?.content;
    if (!rawContent) return { claims: regexClaims, method: "regex" };

    const parsedJson = JSON.parse(rawContent) as { claims?: unknown[] };
    const normalized = (parsedJson.claims ?? []).map((item) => ({
      ...(typeof item === "object" && item !== null ? item : {}),
      source: "requester" as const,
      verified: false as const
    }));

    const validated = z.array(ClaimSchema).safeParse(normalized);
    if (!validated.success) return { claims: regexClaims, method: "regex" };
    return { claims: validated.data, method: "llm" };
  } catch {
    return { claims: regexClaims, method: "regex" };
  } finally {
    clearTimeout(timeout);
  }
}
