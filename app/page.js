"use client";

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

const POLL_MS = 45 * 60 * 1000; // 45분마다 자동 조회
const STORE_KEY = "watched-parcels";
const CARRIERS = { dhl: "DHL", fedex: "FedEx" };
const FILTERS = [["all", "전체"], ["active", "진행중"], ["done", "완료"]];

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
  const [filter, setFilter] = useState("all");
  const [editing, setEditing] = useState(null); // 별명 편집 중인 id
  const [editVal, setEditVal] = useState("");
  const [items, setItems] = useState([]);
  
  // Modals and Interaction states
  const [deletingItem, setDeletingItem] = useState(null);
  const [selectedItem, setSelectedItem] = useState(null);
  const [isShaking, setIsShaking] = useState(false);
  
  const deleteDialogRef = useRef(null);
  const detailDialogRef = useRef(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    try {
      setItems(JSON.parse(localStorage.getItem(STORE_KEY) || "[]"));
    } catch {}
  }, []);

  useEffect(() => {
    localStorage.setItem(STORE_KEY, JSON.stringify(items));
  }, [items]);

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
    setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, checking: true } : x)));
    try {
      const res = await fetch(`/api/track?carrier=${item.carrier}&trackingNumber=${encodeURIComponent(item.trackingNumber)}`);
      const data = await res.json();
      setItems((prev) =>
        prev.map((x) => {
          if (x.id !== item.id) return x;
          const wasDelivered = x.delivered;
          const next = {
            ...x,
            checking: false,
            error: data.error || null,
            status: data.status ?? x.status,
            delivered: !!data.delivered,
            updatedAt: data.updatedAt ?? x.updatedAt ?? null,
            events: data.events ?? x.events ?? [],
            checkedAt: Date.now(),
          };
          if (!wasDelivered && next.delivered) notify(next);
          // 만약 현재 오픈된 모달의 아이템이 갱신되었다면 모달 정보도 갱신
          if (selectedItem && selectedItem.id === x.id) {
            setSelectedItem(next);
          }
          return next;
        })
      );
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
      itemsRef.current.filter((x) => !x.delivered && !x.checking).forEach(check);
    }, POLL_MS);
    return () => clearInterval(t);
  }, []);

  const counts = {
    all: items.length,
    active: items.filter((x) => !x.delivered).length,
    done: items.filter((x) => x.delivered).length,
  };
  
  const visible = items
    .filter((x) => (filter === "all" ? true : filter === "active" ? !x.delivered : x.delivered))
    .sort((a, b) => (a.delivered ? 1 : 0) - (b.delivered ? 1 : 0)); // 진행중 먼저

  return (
    <main className="wrap">
      <div className="hero">
        <span className="badge">◍ 실시간 배송 추적</span>
        <h1>택배 도착 알림</h1>
        <p>택배사를 고르고 송장번호를 입력하세요.<br />45분마다 자동으로 조회하고 도착하면 알림을 보냅니다.</p>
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
              <button key={key} className={filter === key ? "on" : ""} onClick={() => setFilter(key)}>
                {label} <span className="cnt">{counts[key]}</span>
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <div className="empty small"><p>{filter === "done" ? "아직 도착한 택배가 없어요." : "진행 중인 택배가 없어요."}</p></div>
          ) : (
            <motion.ul className="list" layout>
              <AnimatePresence mode="popLayout">
                {visible.map((x) => {
                  return (
                    <motion.li
                      key={x.id}
                      layout
                      initial={{ opacity: 0, y: 12, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.92, transition: { duration: 0.15 } }}
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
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
                          {!x.checking && !x.error && x.checkedAt ? (
                            <div className="checked">{timeAgo(x.checkedAt)} 확인함</div>
                          ) : null}
                        </div>
                        <div className="actions">
                          <button className={`ghost ${x.checking ? "spin" : ""}`} onClick={(e) => { e.stopPropagation(); check(x); }} disabled={x.checking} title="새로고침">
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

