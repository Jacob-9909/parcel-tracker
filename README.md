# 택배 도착 알림 (FedEx / DHL)

택배사를 토글로 고르고 송장번호를 입력하면 도착 여부를 조회하고, 3분마다 자동 재조회하여 **도착 완료 시 브라우저 알림**을 보냅니다. 조회는 **스마트택배(스윗트래커) 통합조회 API** 하나로 FedEx·DHL을 모두 처리합니다.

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
