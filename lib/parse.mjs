// Normalize a 스마트택배(sweettracker) trackingInfo response to { delivered, status }.
// completeYN "Y" = 배송완료, level 6 = 배송완료, lastStateDetail.kind = 현재 상태 텍스트.
export function parseSmart(json) {
  if (json?.status === false) return { error: json.msg || json.code || "조회 실패" };
  const delivered = json?.completeYN === "Y" || json?.complete === true || json?.level === 6;
  const status =
    json?.lastStateDetail?.kind ||
    json?.lastDetail?.kind ||
    (delivered ? "배송완료" : "조회 대기 중");
  return { delivered, status };
}

// ponytail: one runnable check — `node lib/parse.mjs`. Fails loud if parsing breaks.
if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import("node:assert")).default;
  assert.deepStrictEqual(
    parseSmart({ completeYN: "Y", level: 6, lastStateDetail: { kind: "배송완료" } }),
    { delivered: true, status: "배송완료" }
  );
  assert.deepStrictEqual(
    parseSmart({ completeYN: "N", level: 3, lastStateDetail: { kind: "간선상차" } }),
    { delivered: false, status: "간선상차" }
  );
  assert.strictEqual(parseSmart({ status: false, msg: "운송장 미등록" }).error, "운송장 미등록");
  assert.strictEqual(parseSmart({ level: 6 }).delivered, true);
  console.log("parse.mjs: all checks passed");
}
