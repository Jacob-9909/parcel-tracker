"use client";

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

// 스마트택배 한도: 같은 송장번호는 월 100건 중 1건만 차감(= 월 100건은 "고유 송장" 수),
// 대신 송장당 하루 10회. 브라우저를 켜두는 09~17시 기준 1시간 간격 = 자동 최대 9회, 수동 1회 여유.
const POLL_MS = 60 * 60 * 1000;
const TICK_MS = 60 * 1000; // checkedAt 만료 기준 — 페이지를 다시 열어도 타이머가 리셋되지 않음
const DAILY_CAP = 10;
const usedToday = (x) => (x.quotaDay === new Date().toDateString() ? x.quotaCount || 0 : 0);
// 브라우저 로컬 시간(=한국 시간) 기준 근무시간에만 자동 조회. WORK_TO 시각대는 포함 —
// 퇴근 직전(17시대) 마지막 한 번을 받기 위해서다. 9~17시 = 자동 최대 9회, 수동 1회 여유.
const WORK_FROM = 9, WORK_TO = 17;
const inWorkHours = () => { const h = new Date().getHours(); return h >= WORK_FROM && h <= WORK_TO; };

// 카드에 표시할 다음 자동 조회 안내. 도착한 건 더 조회하지 않으므로 표시할 것도 없다.
function nextCheckLabel(x) {
  if (x.delivered) return null;
  if (usedToday(x) >= DAILY_CAP) return "오늘 한도 소진";
  if (!inWorkHours()) return `${WORK_FROM}시부터 재개`;
  const left = (x.checkedAt || 0) + POLL_MS - Date.now();
  return left <= 0 ? "곧 조회" : `다음 조회 ${Math.ceil(left / 60000)}분 후`;
}
const STORE_KEY = "watched-parcels";
const CARRIERS = { dhl: "DHL", fedex: "FedEx" };
// 한도 소진 시 택배사 공식 조회 페이지로 보낸다 — 우리 한도와 무관하게 최신 상태를 볼 수 있다.
const TRACK_URL = {
  dhl: (n) => `https://www.dhl.com/kr-ko/home/tracking.html?submit=1&tracking-id=${n}`,
  fedex: (n) => `https://www.fedex.com/fedextrack/?trknbr=${n}`,
};
const FILTERS = [["all", "전체"], ["active", "진행중"], ["done", "완료"]];
const COLLAPSE_AT = 3; // 한 날짜에 이보다 많으면 접어둔다

const dayKey = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
// 도착일 = 도착 상태일 때 택배사가 마지막으로 스캔한 시각. 그게 없으면 우리가 확인한 시각으로 대체.
const arrivedOn = (x) => (x.delivered && (x.updatedAt || x.checkedAt) ? dayKey(x.updatedAt || x.checkedAt) : null);

function timeAgo(ts) {
  if (!ts) return "";
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}
function fmtDateTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function Home() {
  const [carrier, setCarrier] = useState("dhl");
  const [input, setInput] = useState("");
  const [filter, setFilter] = useState("active"); // 완료된 과거 건은 기본으로 안 쌓이게 — 달력/완료 탭에서 본다
  const [editing, setEditing] = useState(null); // 별명 편집 중인 id
  const [editVal, setEditVal] = useState("");
  const [items, setItems] = useState([]);
  const [, setNow] = useState(0); // 1분마다 리렌더 트리거 (남은 횟수·시간 표시용)
  const [cal, setCal] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [pickedDay, setPickedDay] = useState(null); // 캘린더에서 고른 날짜 = 목록 필터
  const [expanded, setExpanded] = useState(() => new Set()); // 3개 넘게 펼친 날짜 그룹
  
  // Modals and Interaction states
  const [deletingItem, setDeletingItem] = useState(null);
  const [selectedItem, setSelectedItem] = useState(null);
  const [isShaking, setIsShaking] = useState(false);
  
  const deleteDialogRef = useRef(null);
  const detailDialogRef = useRef(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // 불러오기 전에는 절대 저장하지 않는다 — 초기 [] 가 저장된 데이터를 덮어쓰는 사고를 막는다.
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      setItems(JSON.parse(localStorage.getItem(STORE_KEY) || "[]"));
    } catch {}
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(STORE_KEY, JSON.stringify(items));
  }, [items, hydrated]);

  function notify(item) {
    const name = item.nickname || `${CARRIERS[item.carrier]} ${item.trackingNumber}`;
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      new Notification("📦 도착 완료", { body: `${name} 배송이 도착했어요.` });
    }
    fetch("/api/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ carrier: item.carrier, trackingNumber: item.trackingNumber, status: item.status, nickname: item.nickname }),
    }).catch(() => {});
  }

  async function check(item) {
    // 자동·수동·등록 세 경로가 모두 여기로 들어오므로 한도 가드는 여기 하나면 된다.
    const cur = itemsRef.current.find((x) => x.id === item.id) || item;
    const used = usedToday(cur);
    if (used >= DAILY_CAP) return;
    const quotaDay = new Date().toDateString();
    setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, checking: true, quotaDay, quotaCount: used + 1 } : x)));
    try {
      const res = await fetch(`/api/track?carrier=${item.carrier}&trackingNumber=${encodeURIComponent(item.trackingNumber)}`);
      const data = await res.json();
      // 알림 발송은 setItems 업데이트 함수 밖에서 — 업데이트 함수는 React가 두 번 부를 수 있고
      // 그러면 메일이 두 통 나간다.
      const fields = {
        checking: false,
        error: data.error || null,
        status: data.status ?? cur.status,
        delivered: !!data.delivered,
        updatedAt: data.updatedAt ?? cur.updatedAt ?? null,
        events: data.events ?? cur.events ?? [],
        checkedAt: Date.now(),
      };
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, ...fields } : x)));
      if (!cur.delivered && fields.delivered) notify({ ...cur, ...fields });
      // 열려있는 상세 모달도 갱신
      setSelectedItem((s) => (s && s.id === item.id ? { ...s, ...fields } : s));
    } catch (e) {
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, checking: false, error: String(e) } : x)));
    }
  }

  async function add() {
    const trackingNumber = input.replace(/\s+/g, ""); // 공백 전부 제거
    if (!trackingNumber) {
      setIsShaking(true);
      setTimeout(() => setIsShaking(false), 400);
      return;
    }
    // 같은 송장을 두 장 만들면 하루 10회 한도를 둘이 나눠 쓴다 — 기존 카드를 새로고침.
    const dup = items.find((x) => x.carrier === carrier && x.trackingNumber === trackingNumber);
    if (dup) {
      setInput("");
      check(dup);
      return;
    }
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      await Notification.requestPermission();
    }
    const item = { id: `${carrier}-${trackingNumber}-${Date.now()}`, carrier, trackingNumber, nickname: "", status: "조회 중…", delivered: false, events: [], checking: true };
    setItems((prev) => [item, ...prev]);
    setInput("");
    check(item);
  }

  function remove(id) {
    setItems((prev) => prev.filter((x) => x.id !== id));
  }

  function startEdit(item, e) {
    e.stopPropagation(); // 카드 클릭 상세 열기 전파 방지
    setEditing(item.id);
    setEditVal(item.nickname || "");
  }

  function saveEdit(id) {
    setItems((prev) => prev.map((x) => (x.id === id ? { ...x, nickname: editVal.trim() } : x)));
    setEditing(null);
  }

  function openDetail(item) {
    setSelectedItem(item);
    detailDialogRef.current?.showModal();
  }

  function openDeleteConfirm(item, e) {
    e.stopPropagation(); // 카드 클릭 상세 열기 전파 방지
    setDeletingItem(item);
    deleteDialogRef.current?.showModal();
  }

  const handleBackdropClick = (e, ref) => {
    if (e.target === ref.current) {
      ref.current.close();
    }
  };

  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now()); // 남은 시간·"N분 전" 표시 갱신
      if (!inWorkHours()) return;
      itemsRef.current
        .filter((x) => !x.delivered && !x.checking && Date.now() - (x.checkedAt || 0) >= POLL_MS)
        .forEach(check);
    }, TICK_MS);
    return () => clearInterval(t);
  }, []);

  const counts = {
    all: items.length,
    active: items.filter((x) => !x.delivered).length,
    done: items.filter((x) => x.delivered).length,
  };
  
  // 날짜를 고르면 그날 도착한 것만. 아니면 기존 진행중/완료 필터.
  const visible = items.filter((x) =>
    pickedDay ? arrivedOn(x) === pickedDay : filter === "all" ? true : filter === "active" ? !x.delivered : x.delivered
  );

  // 진행 중이 맨 위, 그 아래로 도착일 최신순 그룹.
  const arrivedAt = (x) => x.updatedAt || x.checkedAt || 0;
  const groups = [];
  if (pickedDay) {
    groups.push({ key: pickedDay, label: null, items: visible });
  } else {
    const active = visible.filter((x) => !x.delivered);
    if (active.length) groups.push({ key: "active", label: "진행 중", items: active });
    const byDay = {};
    for (const x of visible.filter((x) => x.delivered)) (byDay[arrivedOn(x) || "unknown"] ||= []).push(x);
    for (const k of Object.keys(byDay).sort().reverse()) {
      groups.push({
        key: k,
        label: k === "unknown" ? "날짜 미상" : `${+k.slice(5, 7)}월 ${+k.slice(8)}일`,
        items: byDay[k].sort((a, b) => arrivedAt(b) - arrivedAt(a)),
      });
    }
  }

  // 헤더·카드·더보기를 한 줄짜리 행으로 펼쳐서 하나의 map으로 렌더한다.
  const rows = [];
  for (const g of groups) {
    if (groups.length > 1 && g.label) rows.push({ kind: "head", key: `h-${g.key}`, g });
    const open = expanded.has(g.key);
    for (const x of open ? g.items : g.items.slice(0, COLLAPSE_AT)) rows.push({ kind: "item", key: x.id, x });
    if (g.items.length > COLLAPSE_AT) rows.push({ kind: "more", key: `m-${g.key}`, g, open });
  }

  const toggleGroup = (key) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });

  return (
    <main className="wrap">
      <div className="hero">
        <span className="badge">◍ 실시간 배송 추적</span>
        <h1>택배 도착 알림</h1>
        <p>택배사를 고르고 송장번호를 입력하세요.<br />근무시간(09~17시)에 1시간마다 자동으로 확인하고 도착하면 알림을 보냅니다. 그만 볼 택배는 삭제하세요.</p>
      </div>

      <div className="toggle">
        <span className={`glider ${carrier}`} />
        {Object.entries(CARRIERS).map(([key, label]) => (
          <button key={key} className={key} aria-selected={carrier === key} onClick={() => setCarrier(key)}>
            <span className="dot" />
            {label}
          </button>
        ))}
      </div>

      <form className={`field ${isShaking ? "is-shaking" : ""}`} onSubmit={(e) => { e.preventDefault(); add(); }}>
        <SearchIcon />
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`${CARRIERS[carrier]} 송장번호 입력`}
          enterKeyHint="send"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
        />
        <button type="submit" className={`submit ${input.trim() ? "active" : ""}`} aria-label="추가">
          <span className="key-label">Enter</span>
          <span className="key-symbol">↵</span>
        </button>
      </form>
      <p className="hint">추가한 뒤 이름을 눌러 별명을 달 수 있어요. (예: 엄마 선물)</p>

      {items.length === 0 ? (
        <div className="empty">
          <div className="big">📭</div>
          <p>아직 추적 중인 택배가 없어요.<br />위에 송장번호를 입력해 추가해보세요.</p>
        </div>
      ) : (
        <>
          <div className="filters">
            {FILTERS.map(([key, label]) => (
              <button
                key={key}
                className={!pickedDay && filter === key ? "on" : ""}
                onClick={() => { setFilter(key); setPickedDay(null); }}
              >
                {label} <span className="cnt">{counts[key]}</span>
              </button>
            ))}
            {/* 네이티브 popover — 목록을 밀지 않고 위에 뜬다. 바깥 클릭·Escape 닫기는 브라우저가 해준다. */}
            <button className="cal-toggle" popoverTarget="calpop">📅 달력</button>
          </div>

          <div id="calpop" popover="auto" className="cal-pop">
            <Calendar
              year={cal.y}
              month={cal.m}
              items={items}
              selected={pickedDay}
              onPick={(k) => { setPickedDay(k); document.getElementById("calpop")?.hidePopover(); }}
              onMove={(delta) => setCal(({ y, m }) => { const d = new Date(y, m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() }; })}
            />
          </div>

          {pickedDay && (
            <div className="day-chip">
              {+pickedDay.slice(5, 7)}월 {+pickedDay.slice(8)}일 도착 <b>{visible.length}건</b>
              <button onClick={() => setPickedDay(null)}>전체 보기 ✕</button>
            </div>
          )}

          {visible.length === 0 ? (
            <div className="empty small"><p>{pickedDay ? "그날 도착한 택배가 없어요." : filter === "done" ? "아직 도착한 택배가 없어요." : "진행 중인 택배가 없어요."}</p></div>
          ) : (
            <motion.ul className="list">
              <AnimatePresence initial={false}>
                {rows.map((row) => {
                  if (row.kind === "head") {
                    return (
                      <motion.li key={row.key} className="group-head">
                        {row.g.label}
                        <span className="cnt">{row.g.items.length}</span>
                      </motion.li>
                    );
                  }
                  if (row.kind === "more") {
                    return (
                      <motion.li key={row.key} className="group-more">
                        <button onClick={() => toggleGroup(row.g.key)}>
                          {row.open ? "접기 ▲" : `${row.g.items.length - COLLAPSE_AT}개 더 보기 ▼`}
                        </button>
                      </motion.li>
                    );
                  }
                  const x = row.x;
                  return (
                    <motion.li
                      key={x.id}
                      // y(=transform)를 건드리면 .card의 transform transition과 이중으로 걸린다. opacity만.
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0, transition: { duration: 0.08 } }}
                      transition={{ duration: 0.12, ease: "easeOut" }}
                      className={`card ${
                        x.delivered 
                          ? "delivered" 
                          : x.error 
                            ? "error-state" 
                            : x.checking 
                              ? "checking-state" 
                              : ""
                      }`}
                      onClick={() => openDetail(x)}
                      // 카드 전체가 상세 모달을 여는 클릭 영역이므로 키보드로도 열려야 한다
                      role="button"
                      tabIndex={0}
                      aria-label={`${x.nickname || x.trackingNumber} 배송 상세 보기`}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return; // 카드 안 버튼의 Enter는 그쪽 몫
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openDetail(x);
                        }
                      }}
                    >
                      <div className="card-main">
                        <div className="icon">{x.delivered ? "✅" : x.error ? "⚠️" : "🚚"}</div>
                        <div className="meta">
                          <div className="top">
                            <span className={`chip ${x.carrier}`}>{CARRIERS[x.carrier]}</span>
                            <AnimatePresence mode="wait">
                              {editing === x.id ? (
                                <motion.input
                                  key="edit-input"
                                  initial={{ opacity: 0, scale: 0.95 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  exit={{ opacity: 0, scale: 0.95 }}
                                  transition={{ duration: 0.12 }}
                                  className="nick-edit"
                                  value={editVal}
                                  autoFocus
                                  maxLength={20}
                                  placeholder="별명 입력"
                                  onClick={(e) => e.stopPropagation()} // 상세 보기 모달 전파 차단
                                  onChange={(e) => setEditVal(e.target.value)}
                                  onBlur={() => saveEdit(x.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") saveEdit(x.id);
                                    if (e.key === "Escape") setEditing(null);
                                  }}
                                />
                              ) : (
                                <motion.div
                                  key="text-display"
                                  initial={{ opacity: 0, y: -4 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: 4 }}
                                  transition={{ duration: 0.15 }}
                                  style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}
                                >
                                  <button className={`title ${x.nickname ? "" : "unnamed"}`} onClick={(e) => startEdit(x, e)} title="별명 편집">
                                    {x.nickname || x.trackingNumber}
                                  </button>
                                  {x.nickname ? <span className="sub">{x.trackingNumber}</span> : (
                                    <button className="add-nick" onClick={(e) => startEdit(x, e)}>+ 별명</button>
                                  )}
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                          <div className={`status ${x.error ? "err" : ""}`}>
                            {x.checking ? (
                              <><span className="pulse" /> 조회 중…</>
                            ) : x.error ? (
                              x.error
                            ) : (
                              <>
                                {!x.delivered && <span className="pulse" />}
                                <span>{x.status}</span>
                                {x.updatedAt ? <span className="when">· {fmtDateTime(x.updatedAt)}</span> : null}
                              </>
                            )}
                          </div>
                          {!x.checking && x.checkedAt ? (
                            <div className="checked">
                              {timeAgo(x.checkedAt)} 확인함
                              {nextCheckLabel(x) ? ` · ${nextCheckLabel(x)}` : ""}
                              {!x.delivered && usedToday(x) < DAILY_CAP ? ` · 오늘 ${DAILY_CAP - usedToday(x)}회 남음` : null}
                              {!x.delivered && usedToday(x) >= DAILY_CAP ? (
                                <>
                                  {" · "}
                                  <a
                                    className="direct"
                                    href={TRACK_URL[x.carrier](x.trackingNumber)}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={(e) => e.stopPropagation()} // 카드 상세 모달 전파 차단
                                  >
                                    {CARRIERS[x.carrier]}에서 직접 조회 ↗
                                  </a>
                                </>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                        <div className="actions">
                          <button
                            className={`ghost ${x.checking ? "spin" : ""}`}
                            onClick={(e) => { e.stopPropagation(); check(x); }}
                            disabled={x.checking || usedToday(x) >= DAILY_CAP}
                            title={usedToday(x) >= DAILY_CAP ? "오늘 조회 한도(10회) 소진" : `새로고침 (오늘 ${usedToday(x)}/${DAILY_CAP})`}
                          >
                            <RefreshIcon />
                          </button>
                          <button className="ghost" onClick={(e) => openDeleteConfirm(x, e)} title="삭제">
                            <TrashIcon />
                          </button>
                        </div>
                      </div>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </motion.ul>
          )}
        </>
      )}

      {/* ---- Delete Confirmation Dialog Modal ---- */}
      <dialog
        ref={deleteDialogRef}
        className="t-modal"
        onClick={(e) => handleBackdropClick(e, deleteDialogRef)}
        onClose={() => setDeletingItem(null)}
      >
        {deletingItem && (
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div className="modal-header">
              <h3>📦 택배 추적 삭제</h3>
              <button className="modal-close-btn" onClick={() => deleteDialogRef.current?.close()}>&times;</button>
            </div>
            <p style={{ margin: 0, fontSize: "14.5px", lineHeight: "1.6", color: "var(--muted)" }}>
              <strong style={{ color: "var(--text)" }}>{deletingItem.nickname || deletingItem.trackingNumber}</strong> 택배의 추적을 중단하고 목록에서 삭제하시겠습니까?
            </p>
            <div className="modal-actions">
              <button className="modal-btn secondary" onClick={() => deleteDialogRef.current?.close()}>취소</button>
              <button className="modal-btn danger" onClick={() => {
                remove(deletingItem.id);
                deleteDialogRef.current?.close();
              }}>삭제</button>
            </div>
          </div>
        )}
      </dialog>

      {/* ---- Timeline Detail Dialog Modal ---- */}
      <dialog
        ref={detailDialogRef}
        className="t-modal"
        onClick={(e) => handleBackdropClick(e, detailDialogRef)}
        onClose={() => setSelectedItem(null)}
      >
        {selectedItem && (
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div className="modal-header">
              <h3>📦 배송 상세 정보</h3>
              <button className="modal-close-btn" onClick={() => detailDialogRef.current?.close()}>&times;</button>
            </div>
            
            <div className="modal-detail-info">
              <div className="modal-detail-row">
                <span className="modal-detail-label">택배사</span>
                <span className={`chip ${selectedItem.carrier}`}>{CARRIERS[selectedItem.carrier]}</span>
              </div>
              <div className="modal-detail-row">
                <span className="modal-detail-label">송장번호</span>
                <span className="modal-detail-value">{selectedItem.trackingNumber}</span>
              </div>
              {selectedItem.nickname && (
                <div className="modal-detail-row">
                  <span className="modal-detail-label">별명</span>
                  <span className="modal-detail-value">{selectedItem.nickname}</span>
                </div>
              )}
              <div className="modal-detail-row">
                <span className="modal-detail-label">현재 상태</span>
                <span className="modal-detail-value" style={{ color: selectedItem.delivered ? "var(--green)" : "var(--amber)" }}>
                  {selectedItem.status}
                </span>
              </div>
              {selectedItem.checkedAt && (
                <div className="modal-detail-row">
                  <span className="modal-detail-label">최종 동기화</span>
                  <span className="modal-detail-value">{fmtDateTime(selectedItem.checkedAt)}</span>
                </div>
              )}
            </div>

            <div className="modal-timeline-title">배송 타임라인 ({selectedItem.events?.length || 0})</div>
            <div className="modal-timeline-container">
              {selectedItem.events && selectedItem.events.length > 0 ? (
                <ol className="timeline" style={{ borderTop: "none", marginTop: 0, paddingTop: 0 }}>
                  {[...selectedItem.events].reverse().map((e, i) => (
                    <li key={i} className={i === 0 ? "cur" : ""}>
                      <span className="tdot" />
                      <div className="tbody">
                        <div className="tk">{e.kind}</div>
                        <div className="tm">
                          {e.time ? fmtDateTime(e.time) : e.timeString}
                          {e.where ? ` · ${e.where}` : ""}
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <div style={{ textAlign: "center", color: "var(--muted)", padding: "32px 0", fontSize: "14px" }}>
                  📦 아직 상세 운송 이력이 등록되지 않았습니다.
                </div>
              )}
            </div>

            <div className="modal-actions">
              <button className="modal-btn secondary" onClick={() => detailDialogRef.current?.close()}>닫기</button>
            </div>
          </div>
        )}
      </dialog>
    </main>
  );
}

const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];

function Calendar({ year, month, items, selected, onPick, onMove }) {
  const startPad = (new Date(year, month, 1).getDay() + 6) % 7; // 월요일 시작
  const lastDate = new Date(year, month + 1, 0).getDate();
  const prefix = `${year}-${String(month + 1).padStart(2, "0")}`;

  const byDay = {};
  for (const x of items) {
    const k = arrivedOn(x);
    if (k) (byDay[k] ||= []).push(x);
  }
  const monthTotal = Object.keys(byDay).filter((k) => k.startsWith(prefix)).reduce((n, k) => n + byDay[k].length, 0);
  const todayKey = dayKey(Date.now());

  return (
    <div className="cal">
      <div className="cal-head">
        <div className="cal-title">
          {year}년 {month + 1}월
          <span className="cal-total">도착 {monthTotal}건</span>
        </div>
        <div className="cal-nav">
          <button onClick={() => onMove(-1)} aria-label="이전 달">‹</button>
          <button onClick={() => onMove(1)} aria-label="다음 달">›</button>
        </div>
      </div>
      <div className="cal-grid">
        {WEEKDAYS.map((w) => <div key={w} className="cal-w">{w}</div>)}
        {Array.from({ length: startPad }, (_, i) => <div key={`pad${i}`} />)}
        {Array.from({ length: lastDate }, (_, i) => {
          const d = i + 1;
          const k = `${prefix}-${String(d).padStart(2, "0")}`;
          const list = byDay[k] || [];
          return (
            <button
              key={k}
              className={`cal-d ${selected === k ? "on" : ""} ${k === todayKey ? "today" : ""}`}
              onClick={() => onPick(selected === k ? null : k)}
              disabled={list.length === 0}
              aria-label={`${month + 1}월 ${d}일 도착 ${list.length}건`}
            >
              <span className="n">{d}</span>
              <span className="dots">
                {list.slice(0, 4).map((x, j) => <i key={j} className={x.carrier} />)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" />
    </svg>
  );
}
function ArrowIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
function RefreshIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a9 9 0 1 1-2.6-6.4" /><path d="M21 3v5h-5" />
    </svg>
  );
}
function TrashIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
    </svg>
  );
}

