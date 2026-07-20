import nodemailer from "nodemailer";

export const dynamic = "force-dynamic";

// 도착 시 클라이언트가 호출 → Gmail로 알림 메일 발송 (탭 열려있을 때만)
export async function POST(request) {
  const user = process.env.EMAIL_SENDER;
  const pass = process.env.EMAIL_PASSWORD;
  const to = process.env.EMAIL_RECIPIENT || user;
  if (!user || !pass) return Response.json({ error: "EMAIL_SENDER/EMAIL_PASSWORD not set" }, { status: 500 });

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }
  const { carrier = "", trackingNumber = "", status = "" } = body;
  if (!trackingNumber) return Response.json({ error: "trackingNumber required" }, { status: 400 });

  const transporter = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
  try {
    await transporter.sendMail({
      from: user,
      to,
      subject: `📦 [도착완료] ${carrier.toUpperCase()} ${trackingNumber}`,
      text: `택배가 도착했어요.\n\n택배사: ${carrier.toUpperCase()}\n송장번호: ${trackingNumber}\n상태: ${status}`,
    });
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: String(e.message || e) }, { status: 502 });
  }
}
