const verifyBaseUrl = "https://verify.twilio.com/v2/Services";

type TwilioConfig = {
  accountSid: string;
  authToken: string;
  serviceSid: string;
};

export class SmsVerificationError extends Error {}

function getTwilioConfig(): TwilioConfig | null {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const serviceSid = process.env.TWILIO_VERIFY_SERVICE_SID;
  if (!accountSid || !authToken || !serviceSid) return null;
  if (!/^AC[\da-f]{32}$/i.test(accountSid) || !/^VA[\da-f]{32}$/i.test(serviceSid)) return null;
  return { accountSid, authToken, serviceSid };
}

export function isSmsVerificationConfigured(): boolean {
  return getTwilioConfig() !== null;
}

export function normalizeEgyptianPhone(phone: string): string | null {
  const compact = phone.trim().replace(/[\s().-]/g, "");
  const digits = compact.replace(/\D/g, "");
  if (/^01[0125]\d{8}$/.test(digits)) return `+20${digits.slice(1)}`;
  if (/^201[0125]\d{8}$/.test(digits)) return `+${digits}`;
  if (/^00201[0125]\d{8}$/.test(digits)) return `+${digits.slice(2)}`;
  return null;
}

async function twilioRequest(path: "Verifications" | "VerificationCheck", fields: Record<string, string>): Promise<{ status?: string }> {
  const config = getTwilioConfig();
  if (!config) throw new SmsVerificationError("SMS verification is not configured");

  let response: Response;
  try {
    response = await fetch(`${verifyBaseUrl}/${config.serviceSid}/${path}`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.accountSid}:${config.authToken}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json"
      },
      body: new URLSearchParams(fields),
      signal: AbortSignal.timeout(7000)
    });
  } catch {
    throw new SmsVerificationError("SMS verification provider is unavailable");
  }

  const result = await response.json().catch(() => ({})) as { status?: string };
  if (!response.ok) throw new SmsVerificationError("SMS verification request failed");
  return result;
}

export async function sendPasswordRecoveryCode(phone: string): Promise<boolean> {
  const result = await twilioRequest("Verifications", { To: phone, Channel: "sms" });
  return result.status === "pending";
}

export async function checkPasswordRecoveryCode(phone: string, code: string): Promise<boolean> {
  const result = await twilioRequest("VerificationCheck", { To: phone, Code: code });
  return result.status === "approved";
}
