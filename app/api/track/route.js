import { parseSmart } from "../../../lib/parse.mjs";

export const dynamic = "force-dynamic";

const CARRIER = { dhl: 13, fedex: 21 }; // 스마트택배 택배사 코드
const BASE = "https://info.sweettracker.co.kr/api/v1/trackingInfo";

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const carrier = searchParams.get("carrier");
  const trackingNumber = (searchParams.get("trackingNumber") || "").trim();
  const code = CARRIER[carrier];
  if (!trackingNumber) return Response.json({ error: "trackingNumber required" }, { status: 400 });
  if (!code) return Response.json({ error: "carrier must be dhl or fedex" }, { status: 400 });

  const key = process.env.SWEETTRACKER_API_KEY;
  if (!key) return Response.json({ error: "SWEETTRACKER_API_KEY not set" }, { status: 500 });

  // 2026-10-30부터 GET 지원 종료 — POST(form-urlencoded)만 지원.
  const body = new URLSearchParams({ t_key: key, t_code: String(code), t_invoice: trackingNumber });
  try {
    const res = await fetch(BASE, { method: "POST", body });
    if (!res.ok) throw new Error(`sweettracker HTTP ${res.status}`);
    return Response.json(parseSmart(await res.json()));
  } catch (e) {
    return Response.json({ error: String(e.message || e) }, { status: 502 });
  }
}
