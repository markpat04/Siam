import { customerClient } from "./customer.mjs";
const el = (id) => document.getElementById(id),
  th = document.querySelector("main").dataset.locale === "th";
const say = (en, thai) => {
  el("status").textContent = th ? thai : en;
};
let client,
  email = "",
  version = 0,
  busy = false;
async function run(action) {
  if (busy) return;
  busy = true;
  try {
    await action();
  } catch {
    say(
      "Unable to complete the request. Try again.",
      "ไม่สามารถทำรายการได้ กรุณาลองอีกครั้ง",
    );
  } finally {
    busy = false;
  }
}
async function refresh() {
  const current = ++version;
  el("bookings").replaceChildren();
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  const session = data.session;
  el("email-form").hidden = !!session;
  el("code-form").hidden = true;
  el("refresh").hidden = !session;
  el("signout").hidden = !session;
  if (!session) {
    say(
      "Sign in with the email used for your booking.",
      "เข้าสู่ระบบด้วยอีเมลที่ใช้จอง",
    );
    return;
  }
  say("Checking bookings…", "กำลังตรวจสอบการจอง…");
  const response = await fetch("/api/bookings", {
    headers: { Authorization: "Bearer " + session.access_token },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Unavailable");
  const rows = await response.json();
  if (current !== version) return;
  const states = th
    ? {
        held: "รอตรวจสอบการชำระเงิน",
        confirmed: "ยืนยันแล้ว",
        expired: "หมดเวลาชำระเงิน",
        review: "เจ้าหน้าที่กำลังตรวจสอบ",
      }
    : {
        held: "Payment pending",
        confirmed: "Confirmed",
        expired: "Payment window expired",
        review: "Staff review required",
      };
  for (const b of rows) {
    const item = document.createElement("li"),
      s = b.snapshot;
    const fields = [
      s.tour?.[th ? "th" : "en"]?.title ?? "Siam",
      (th ? "หมายเลขการจอง: " : "Reference: ") + b.id,
      (th ? "สถานะ: " : "Status: ") + (states[b.state] ?? b.state),
      (th ? "วันเดินทาง: " : "Travel date: ") + s.travel_date,
      (th ? "จุดรับ: " : "Pickup: ") + (s.pickup ?? ""),
      (th ? "ยอดชำระ: " : "Paid: ") +
        new Intl.NumberFormat(th ? "th" : "en", {
          style: "currency",
          currency: b.currency,
        }).format(b.paid_satang / 100),
    ];
    for (const value of fields) {
      const p = document.createElement("p");
      p.textContent = value;
      item.append(p);
    }
    el("bookings").append(item);
  }
  say(
    rows.length ? "Bookings updated." : "No bookings yet.",
    rows.length ? "อัปเดตการจองแล้ว" : "ยังไม่มีการจอง",
  );
}
el("email-form").addEventListener("submit", (e) => {
  e.preventDefault();
  void run(async () => {
    email = el("email").value.trim();
    const { error } = await client.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    });
    if (error) throw error;
    el("email-form").hidden = true;
    el("code-form").hidden = false;
    el("code").focus();
    say("Enter the code from your email.", "กรอกรหัสจากอีเมล");
  });
});
el("code-form").addEventListener("submit", (e) => {
  e.preventDefault();
  void run(async () => {
    const { error } = await client.auth.verifyOtp({
      email,
      token: el("code").value,
      type: "email",
    });
    if (error) throw error;
    el("code").value = "";
    await refresh();
  });
});
el("change").addEventListener("click", () => {
  el("code-form").hidden = true;
  el("email-form").hidden = false;
  el("code").value = "";
  el("email").focus();
});
el("refresh").addEventListener("click", () => void run(refresh));
el("signout").addEventListener(
  "click",
  () =>
    void run(async () => {
      ++version;
      el("bookings").replaceChildren();
      const { error } = await client.auth.signOut();
      if (error) throw error;
      await refresh();
    }),
);
void run(async () => {
  client = await customerClient();
  client.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") {
      ++version;
      el("bookings").replaceChildren();
      el("email-form").hidden = false;
      el("code-form").hidden = true;
      el("refresh").hidden = true;
      el("signout").hidden = true;
      say(
        "Sign in with the email used for your booking.",
        "เข้าสู่ระบบด้วยอีเมลที่ใช้จอง",
      );
    }
  });
  await refresh();
});
