import "./globals.css";

export const metadata = {
  title: "택배 도착 알림 · FedEx / DHL",
  description: "FedEx·DHL 송장을 등록하면 자동으로 조회하고 도착 시 알림을 보냅니다.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
