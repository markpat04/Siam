import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const container =
  process.env.SIAM_TEST_POSTGRES_CONTAINER || "supabase_db_siam5-otp";
const database = "siam6_checkout_" + process.pid;
function run(args, input = "") {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", ["exec", "-i", container, ...args]);
    let stdout = "",
      stderr = "";
    child.stdout.on("data", (x) => (stdout += x));
    child.stderr.on("data", (x) => (stderr += x));
    child.on("close", (code) =>
      code ? reject(new Error(stderr)) : resolve(stdout.trim()),
    );
    child.stdin.end(input);
  });
}
const sql = (input) =>
  run(
    ["psql", "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1", "-At"],
    input,
  );
await run(["createdb", "-U", "postgres", database]);
try {
  await sql(
    `create schema auth; create function auth.uid() returns uuid language sql stable as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$; create function auth.jwt() returns jsonb language sql stable as $$ select '{"aal":"aal2","app_metadata":{"siam_role":"staff"}}'::jsonb $$;`,
  );
  for (const name of [
    "20261128093704_tour_publication.sql",
    "20261128093705_departures.sql",
    "20261128093706_bookings.sql",
    "20261129000002_booking_delivery.sql",
  ])
    await sql(
      await readFile(
        new URL("../supabase/migrations/" + name, import.meta.url),
        "utf8",
      ),
    );
  const description = {
    title: "Sea trip",
    destination: "Phang Nga",
    description: "Bay",
    itinerary: "Cruise",
    pickup: "Hotel",
    inclusions: "Lunch",
    cancellation: "24 hours",
    seoTitle: "Sea trip",
    seoDescription: "Sail",
  };
  const content = {
    th: description,
    en: description,
    photos: [
      { url: "https://example.com/photo.webp", alt: { th: "Bay", en: "Bay" } },
    ],
  };
  await sql(
    `insert into public.tours(id,slug,published) values('00000000-0000-4000-8000-000000000010','race','${JSON.stringify(content)}'); insert into public.departures(id,tour_id,travel_date,capacity,adult_satang,child_satang,is_open) values('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000010',current_date+7,1,150050,0,true);`,
  );
  const hold = (key) =>
    sql(
      `select id from public.hold_booking('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-${key}','00000000-0000-4000-8000-000000000011',1,0);`,
    );
  const race = await Promise.allSettled([
    hold("000000000012"),
    hold("000000000013"),
  ]);
  assert.equal(
    race.filter((x) => x.status === "fulfilled").length,
    1,
    "only one customer wins the last seat",
  );
  const id = race.find((x) => x.status === "fulfilled").value;
  await Promise.all([
    sql(`select public.settle_booking('${id}','cs_race',null,'expired');`),
    sql(`select public.settle_booking('${id}','cs_race','pi_race','paid');`),
  ]);
  await Promise.all(
    [1, 2, 3].map(() =>
      sql(`select public.settle_booking('${id}','cs_race','pi_race','paid');`),
    ),
  );
  assert.equal(await sql("select state from public.bookings"), "confirmed");
  assert.equal(await sql("select committed_seats from public.departures"), "1");
  assert.equal(await sql("select count(*) from public.booking_outbox"), "1");
  const claims=await Promise.all([1,2,3].map(()=>sql("select id||':'||claim_token from public.claim_booking_confirmations()")));
  assert.equal(claims.filter(Boolean).length,1,'one worker claims confirmation');
  const [job,claim]=claims.find(Boolean).split(':');
  await sql(`select public.finish_booking_confirmation('${job}','00000000-0000-4000-8000-000000000099',true,null)`);
  assert.equal(await sql("select count(*) from public.booking_outbox where delivered_at is null"),'1','stale acknowledgement ignored');
  await sql(`select public.finish_booking_confirmation('${job}','${claim}',true,null)`);
  assert.equal(await sql("select count(*) from public.booking_outbox where delivered_at is not null"),'1');
  await sql(`select public.resend_booking_confirmation('${id}')`);
  assert.equal(await sql("select count(*) from public.claim_booking_confirmations()"),'1','staff resend can be claimed');
  console.log('PASS: real PostgreSQL exclusive outbox claim, fencing acknowledgement, explicit resend');
  console.log(
    "PASS: real PostgreSQL last-seat race, expiry/payment race, concurrent duplicate fulfillment",
  );
} finally {
  await run(["dropdb", "-U", "postgres", "--force", database]);
}
