import { validateIdentifier } from "./contact-validation";
import crypto from "crypto";
import { cookies } from "next/headers";
import { prisma } from "./prisma";
import { mapUserToDTO } from "./db";
import { UserDTO } from "./types";

export const SESSION_COOKIE_NAME = "wm_prod_session";
export const OTP_CHALLENGE_COOKIE_NAME = "wm_otp_challenge";

const OTP_SECRET =
  process.env.SESSION_SECRET || "prod_wedding_memories_v2_hmac_secret_key";

export function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function signPayloadHmac(data: string): string {
  if (process.env.NODE_ENV === "production" && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32 || process.env.SESSION_SECRET.startsWith("replace"))) throw new Error("A secure SESSION_SECRET is required.");
  return crypto
    .createHmac("sha256", OTP_SECRET)
    .update(data)
    .digest("base64url");
}

function verifyPayloadHmac(data: string, signature: string): boolean {
  const expected = signPayloadHmac(data);
  const a = Buffer.from(expected, "utf-8");
  const b = Buffer.from(signature, "utf-8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function hashOtpCode(identifier: string, code: string): string {
  return crypto
    .createHmac("sha256", OTP_SECRET)
    .update(`${identifier}:${code.trim()}`)
    .digest("hex");
}

export async function createDatabaseSession(userId: string): Promise<{
  rawToken: string;
  expiresAt: Date;
}> {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30);
  await prisma.session.create({
    data: { tokenHash: hashToken(rawToken), userId, expiresAt },
  });
  return { rawToken, expiresAt };
}

export async function getAuthenticatedUserFromCookies(): Promise<(UserDTO & { sessionStartedAt: string }) | null> {
  const rawToken = cookies().get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(rawToken) },
    include: { user: true },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now()) {
    await prisma.session.deleteMany({ where: { id: session.id } });
    return null;
  }
  return { ...mapUserToDTO(session.user), sessionStartedAt: session.createdAt.toISOString() };
}

export async function revokeCurrentSession(): Promise<void> {
  try {
    const cookieStore = cookies();
    const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!rawToken) return;
    const tokenHash = hashToken(rawToken);
    await prisma.session.deleteMany({ where: { tokenHash } });
  } catch {
    // Ignore errors during sign-out cleanup
  }
}

export async function createOtpChallenge(params: {
  identifier: string;
  channel: "email" | "phone";
}): Promise<{
  identifier: string;
  channel: "email" | "phone";
  expiresInSeconds: number;
  signedChallengeToken: string;
  devVerificationCode?: string;
}> {
  const cleanIdentifier = validateIdentifier(params.identifier, params.channel);

  if (!cleanIdentifier) {
    throw new Error(
      params.channel === "email"
        ? "Please enter a valid email address."
        : "Please enter a valid phone number."
    );
  }

  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = hashOtpCode(cleanIdentifier, code);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

  // Invalidate prior unconsumed codes for this identifier
  await prisma.otpVerification.deleteMany({
    where: {
      identifier: cleanIdentifier,
      channel: params.channel,
      consumedAt: null,
    },
  });

  await prisma.otpVerification.create({
    data: {
      identifier: cleanIdentifier,
      channel: params.channel,
      codeHash,
      expiresAt,
    },
  });

  const challengePayloadB64 = Buffer.from(
    JSON.stringify({
      identifier: cleanIdentifier,
      channel: params.channel,
      codeHash,
      exp: expiresAt.getTime(),
    }),
    "utf-8"
  ).toString("base64url");
  const challengeSig = signPayloadHmac(challengePayloadB64);
  const signedChallengeToken = `${challengePayloadB64}.${challengeSig}`;

  // Optional production email delivery via Resend API if RESEND_API_KEY is configured
  if (params.channel === "email" && process.env.RESEND_API_KEY) {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from:
          process.env.EMAIL_FROM ||
          "Memorica <onboarding@resend.dev>",
        to: [cleanIdentifier],
        subject: `Your Memorica verification code: ${code}`,
        html: `<p>Your verification code for <strong>Memorica</strong> is:</p><h2 style="letter-spacing: 4px;">${code}</h2><p>This code expires in 10 minutes.</p>`,
      }),
    }).catch((e) => console.error("Resend email delivery error:", e));
  }

  const isLocalWithoutProvider =
    (params.channel === "email" && !process.env.RESEND_API_KEY) ||
    (params.channel === "phone" && !process.env.TWILIO_AUTH_TOKEN);

  if (isLocalWithoutProvider) {
    console.info(
      `[Memorica Auth] Verification code for ${cleanIdentifier} (${params.channel}): ${code}`
    );
  }

  return {
    identifier: cleanIdentifier,
    channel: params.channel,
    expiresInSeconds: 600,
    signedChallengeToken,
    ...(isLocalWithoutProvider ? { devVerificationCode: code } : {}),
  };
}

export async function verifyOtpChallenge(params: {
  identifier: string;
  channel: "email" | "phone";
  code: string;
}): Promise<{ verifiedIdentifier: string }> {
  const cleanIdentifier = validateIdentifier(params.identifier, params.channel);

  if (!cleanIdentifier) {
    throw new Error("Invalid email or phone identifier.");
  }

  const expectedHash = hashOtpCode(cleanIdentifier, params.code);

  const record = await prisma.otpVerification.findFirst({
    where: {
      identifier: cleanIdentifier,
      channel: params.channel,
      consumedAt: null,
    },
    orderBy: { createdAt: "desc" },
  });

  if (record) {
    if (record.expiresAt.getTime() < Date.now()) {
      throw new Error(
        "This verification code has expired. Please request a new code."
      );
    }

    if (record.attempts >= 5) {
      throw new Error(
        "Too many incorrect attempts. Please request a new verification code."
      );
    }

    const a = Buffer.from(record.codeHash, "hex");
    const b = Buffer.from(expectedHash, "hex");

    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      await prisma.otpVerification.update({
        where: { id: record.id },
        data: { attempts: { increment: 1 } },
      });
      throw new Error("Invalid verification code. Please check and try again.");
    }

    await prisma.otpVerification.update({
      where: { id: record.id },
      data: { consumedAt: new Date() },
    });

    return { verifiedIdentifier: cleanIdentifier };
  }

  // Fallback to signed OTP challenge cookie across serverless function instances
  const cookieStore = cookies();
  const signedToken = cookieStore.get(OTP_CHALLENGE_COOKIE_NAME)?.value;
  if (signedToken) {
    const parts = signedToken.split(".");
    if (parts.length === 2) {
      const [payloadB64, sig] = parts;
      if (verifyPayloadHmac(payloadB64, sig)) {
        const parsed = JSON.parse(
          Buffer.from(payloadB64, "base64url").toString("utf-8")
        ) as {
          identifier: string;
          channel: "email" | "phone";
          codeHash: string;
          exp: number;
        };

        if (parsed.exp < Date.now()) {
          throw new Error(
            "This verification code has expired. Please request a new code."
          );
        }

        if (
          parsed.identifier === cleanIdentifier &&
          parsed.channel === params.channel
        ) {
          const a = Buffer.from(parsed.codeHash, "hex");
          const b = Buffer.from(expectedHash, "hex");
          if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
            return { verifiedIdentifier: cleanIdentifier };
          }
          throw new Error(
            "Invalid verification code. Please check and try again."
          );
        }
      }
    }
  }

  throw new Error(
    "No active verification code found. Please request a new code."
  );
}
