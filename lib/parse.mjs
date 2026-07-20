// Normalize a 스마트택배(sweettracker) trackingInfo response.
// → { delivered, status, updatedAt, events }
//   status    : 최신 상태 텍스트 (lastStateDetail.kind)
//   updatedAt : 택배사가 마지막으로 스캔한 실제 시각 (epoch ms)
//   events    : 운송 이력 [{ time, timeString, where, kind }] (오래된→최신 순)
export function parseSmart(json) {
  if (json?.status === false) return { error: json.msg || json.code || "조회 실패" };
  const last = json?.lastStateDetail || {};
  const delivered = json?.completeYN === "Y" || json?.complete === true || json?.level === 6;
  const status = last.kind || json?.lastDetail?.kind || (delivered ? "배송완료" : "조회 대기 중");
  const events = Array.isArray(json?.trackingDetails)
    ? json.trackingDetails
        .filter((d) => d && (d.time || d.timeString))
        .map((d) => ({ time: d.time || null, timeString: d.timeString || "", where: d.where || "", kind: d.kind || "" }))
    : [];
  return { delivered, status, updatedAt: last.time || null, events };
}

// ponytail: one runnable check — `node lib/parse.mjs`. Fails loud if parsing breaks.
if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import("node:assert")).default;
  const sample = {
    completeYN: "Y",
    level: 6,
    lastStateDetail: { kind: "배송됨", time: 1776131820000, where: "EDISON" },
    trackingDetails: [
      { kind: "배송 중", time: 1770674460000, timeString: "2026-02-10 07:01:00", where: "CINCINNATI" },
      { kind: "배송됨", time: 1776131820000, timeString: "2026-04-14 10:57:00", where: "EDISON" },
    ],
  };
  const r = parseSmart(sample);
  assert.strictEqual(r.delivered, true);
  assert.strictEqual(r.status, "배송됨");
  assert.strictEqual(r.updatedAt, 1776131820000);
  assert.strictEqual(r.events.length, 2);
  assert.strictEqual(r.events[0].where, "CINCINNATI");
  assert.deepStrictEqual(parseSmart({ completeYN: "N", level: 3, lastStateDetail: { kind: "간선상차" } }), {
    delivered: false, status: "간선상차", updatedAt: null, events: [],
  });
  assert.strictEqual(parseSmart({ status: false, msg: "운송장 미등록" }).error, "운송장 미등록");
  console.log("parse.mjs: all checks passed");
}
