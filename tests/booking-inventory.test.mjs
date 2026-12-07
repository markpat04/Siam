import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  grant usage on schema auth to authenticated;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select current_setting('request.jwt.claims', true)::jsonb $$;
  create function auth.uid() returns uuid language sql stable as
    $$ select (auth.jwt()->>'sub')::uuid $$;
`);
const migrations = new URL("../supabase/migrations/", import.meta.url);
const { readdir } = await import("node:fs/promises");
const migration = (await readdir(migrations)).find((name) =>
  name.endsWith("_tour_publication.sql"),
);
await db.exec(await readFile(new URL(migration, migrations), "utf8"));
const staffId = "00000000-0000-4000-8000-000000000001";

async function login(aal, siam_role) {
  await db.exec("reset role; set role authenticated");
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: staffId, aal, app_metadata: { siam_role } }),
  ]);
}

const description = {
  title: "Sea trip",
  destination: "Phang Nga",
  description: "A day on the bay",
  itinerary: "Morning cruise",
  pickup: "Hotel",
  inclusions: "Lunch",
  cancellation: "24 hours",
  seoTitle: "Phang Nga tour",
  seoDescription: "Sail the bay",
};
const photos = [
  {
    url: "https://example.com/photo.webp",
    alt: { th: "อ่าวพังงา", en: "Phang Nga Bay" },
  },
];
const draft = {
  th: { ...description, title: "เที่ยวอ่าวพังงา" },
  en: description,
  photos,
};
const departureMigration = (await readdir(migrations)).find((name) =>
  name.endsWith("_departures.sql"),
);
if (departureMigration)
  await db.exec(
    await readFile(new URL(departureMigration, migrations), "utf8"),
  );
await db.exec(
  await readFile(new URL("20261128093706_bookings.sql", migrations), "utf8"),
);
// The sold-out fast path replaces hold_booking; the assertions below (retry of a held
// key on a full departure, refusal of a new key) cover both versions.
await db.exec(
  await readFile(new URL("20261207000004_hold_sold_out_fast_path.sql", migrations), "utf8"),
);
await db.exec(
  await readFile(new URL("20261129000001_checkout_rate_limit.sql", migrations), "utf8"),
);
await db.exec(
  await readFile(new URL("20261208000002_checkout_hold.sql", migrations), "utf8"),
);
try {
  await login("aal2", "staff");
  const tour = (
    await db.query(
      "insert into public.tours(slug,published) values ('checkout',$1) returning id",
      [draft],
    )
  ).rows[0];
  const d = (
    await db.query(
      "insert into public.departures(tour_id,travel_date,capacity,adult_satang,child_satang,is_open) values ($1,current_date+7,1,150050,75025,true) returning id",
      [tour.id],
    )
  ).rows[0];
  await db.exec("reset role; set role service_role");
  const key = "00000000-0000-4000-8000-000000000002";
  const hold = () =>
    db.query("select * from public.hold_booking($1,$2,$3,1,0)", [
      staffId,
      key,
      d.id,
    ]);
  const b = (await hold()).rows[0];
  assert.equal(Number(b.amount_satang), 150050);
  assert.equal(new Date(b.hold_until) - new Date(b.created_at), 1800000);
  assert.equal((await hold()).rows[0].id, b.id);
  await assert.rejects(
    db.query("select * from public.hold_booking($1,$2,$3,0,1)", [
      staffId,
      key,
      d.id,
    ]),
    /different selection/,
  );
  await assert.rejects(
    db.query("select * from public.hold_booking($1,$2,$3,1,0)", [
      staffId,
      "00000000-0000-4000-8000-000000000003",
      d.id,
    ]),
    /unavailable/,
  );
  // Combined limit + hold: same booking on retry, errors as data, counter persists.
  const combined = async (k) =>
    (await db.query("select public.checkout_hold($1,$2,$3,1,0) as r", [staffId, k, d.id])).rows[0].r;
  const ok = await combined(key);
  assert.equal(ok.status, "ok");
  assert.equal(ok.booking.id, b.id);
  assert.deepEqual(await combined("00000000-0000-4000-8000-000000000003"), {
    status: "error",
    message: "Departure unavailable",
  });
  await db.exec("reset role");
  assert.equal(
    (await db.query("select attempts from public.checkout_attempt_limits where customer_id=$1", [staffId])).rows[0].attempts,
    2,
  );
  await db.exec("set role service_role");
  for (let i = 0; i < 18; i++) await combined(key);
  assert.deepEqual(await combined(key), { status: "limited" });
  await db.query("select public.settle_booking($1,'cs_1',null,'expired')", [
    b.id,
  ]);
  const b2 = (
    await db.query("select * from public.hold_booking($1,$2,$3,1,0)", [
      staffId,
      "00000000-0000-4000-8000-000000000003",
      d.id,
    ])
  ).rows[0];
  const late = (
    await db.query(
      "select * from public.settle_booking($1,'cs_1','pi_1','paid')",
      [b.id],
    )
  ).rows[0];
  assert.equal(late.state, "review");
  const paid = (
    await db.query(
      "select * from public.settle_booking($1,'cs_2','pi_2','paid')",
      [b2.id],
    )
  ).rows[0];
  assert.equal(paid.state, "confirmed");
  await db.query("select public.settle_booking($1,'cs_2','pi_2','paid')", [
    b2.id,
  ]);
  await db.query("select public.settle_booking($1,'cs_2',null,'expired')", [
    b2.id,
  ]);
  assert.equal(
    (await db.query("select count(*) from public.booking_outbox")).rows[0]
      .count,
    1,
  );
  assert.equal(
    (
      await db.query(
        "select committed_seats from public.departures where id=$1",
        [d.id],
      )
    ).rows[0].committed_seats,
    1,
  );
  await db.exec("reset role");
  await db.exec(await readFile(new URL("20261129000002_booking_delivery.sql", migrations), "utf8"));
  await db.exec("set role service_role");
  const job=(await db.query("select * from public.claim_booking_confirmations()")).rows[0];
  assert.equal(job.booking_id,b2.id);
  assert.equal((await db.query("select * from public.claim_booking_confirmations()")).rows.length,0);
  await db.query("select public.finish_booking_confirmation($1,$2,true,null)",[job.id,'00000000-0000-4000-8000-000000000099']);
  assert.equal((await db.query("select public.resend_booking_confirmation($1) queued",[b2.id])).rows[0].queued,true);
  assert.equal((await db.query("select * from public.claim_booking_confirmations()")).rows.length,0);
  await db.query("select public.finish_booking_confirmation($1,$2,true,null)",[job.id,job.claim_token]);
  assert.equal((await db.query("select public.resend_booking_confirmation($1) queued",[b2.id])).rows[0].queued,true);
  const resent=(await db.query("select * from public.claim_booking_confirmations()")).rows[0];
  assert.notEqual(resent.id,job.id);
  await db.query("select public.finish_booking_confirmation($1,$2,false,'delivery_failed')",[resent.id,resent.claim_token]);
  assert.equal((await db.query("select * from public.claim_booking_confirmations()")).rows.length,0);
  await db.exec("reset role; set role anon");
  await assert.rejects(
    db.query("select * from public.hold_booking($1,$2,$3,1,0)", [
      staffId,
      key,
      d.id,
    ]),
    /permission denied/,
  );
} finally {
  await db.close();
}
