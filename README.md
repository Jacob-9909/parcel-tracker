# 택배 도착 알림 (FedEx / DHL)

택배사를 토글로 고르고 송장번호를 입력하면 **근무시간(09~17시)에 1시간 간격**으로 자동 재조회하여 **도착 완료 시 브라우저 알림 + 메일**을 보냅니다. 그만 볼 택배는 삭제하면 됩니다. 조회는 **스마트택배(스윗트래커) 통합조회 API** 하나로 FedEx·DHL을 모두 처리합니다.

### API 한도에 맞춘 설계

스마트택배 무료 한도는 **월 100건(고유 송장 기준, 같은 송장 재조회는 1건만 차감)** + **송장당 하루 10회**입니다. 그래서:

- 하루 10회는 **송장당** 한도라 항목이 늘어도 서로 뺏지 않습니다. 재조회는 월 100건을 깎지 않으므로 → **월 100건은 "카드를 새로 추가할 때"만 닳습니다.**
- 자동 조회는 `checkedAt` 만료 기준(타이머가 아니라)이라 페이지를 다시 열어도 호출이 새지 않습니다.
- 하루 10회 가드는 `check()` 한 곳에 있습니다 (등록·자동·수동 세 경로가 모두 통과). 소진되면 새로고침 버튼이 비활성화됩니다.
- 카드에 `다음 조회 N분 후 · 오늘 N회 남음` 이 표시됩니다.

## 실행

```bash
npm install
cp .env.local.example .env.local   # SWEETTRACKER_API_KEY 채우기
npm run dev                        # http://localhost:3000
```

## API 키 발급 (무료)

- **data.go.kr** 에서 "스마트택배" 검색 → 활용신청 → 인증키
- 또는 **sweettracker.co.kr** 가입 후 발급
- `.env.local` 의 `SWEETTRACKER_API_KEY=` 에 붙여넣기

> `.env.local` 에 들어있는 `eq04nwS5eQul42h6BZig3Q` 는 스윗트래커 공개 **데모 키**로, 테스트용이라 한도가 낮고 공유됩니다. 실사용 전 본인 키로 교체하세요.

## 배포 (Vercel)

```bash
vercel
# 대시보드 Settings → Environment Variables 에 SWEETTRACKER_API_KEY 등록
```

## 참고

- 브라우저에서 택배사 사이트를 직접 조회할 수 없어(CORS) 서버리스 함수(`app/api/track`)가 대신 조회합니다.
- 택배사 코드: DHL=13, FedEx=21 (`app/api/track/route.js`). 다른 택배사 추가는 여기 map만 늘리면 됩니다.
- 알림은 브라우저 Notification 권한이 필요하며, **탭이 열려 있을 때만** 폴링/알림이 동작합니다. 탭이 닫혀 있어도 받으려면 Vercel Cron + 푸시가 추가로 필요합니다.
- 파싱 로직 점검: `node lib/parse.mjs`
