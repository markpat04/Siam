# หลักฐาน: CI ระดับ production (2026-12-09)

## PR ที่ merge แล้ว
| PR | เรื่อง | merge commit |
|---|---|---|
| [#56](https://github.com/markpat04/Siam/pull/56) | lint, coverage, pgTAP, CodeQL, audit, gitleaks, Dependabot | 83590f5 |
| [#60](https://github.com/markpat04/Siam/pull/60) | UI tests, preview, pin SHA, format, production fix | ea995f8 |
| [#61](https://github.com/markpat04/Siam/pull/61) | ปิด CodeQL ที่เหลือ, LF line endings | aaa6496 |

## Check ของ PR ล่าสุด (#61) — ผ่านทั้งหมด
| check | ผล | เวลา |
|---|---|---|
| preview | pass | 41s |
| staging | skipping | 0 |
| CodeQL | pass | 8s |
| codeql | pass | 1m33s |
| dependencies | pass | 12s |
| secrets | pass | 14s |
| ui | pass | 4m47s |
| verify | pass | 2m57s |
| workflows | pass | 20s |

## Branch protection (อ่านจาก GitHub API)
```json
{"checks":["verify","codeql","dependencies","secrets","ui","workflows"],"deletions":false,"enforce_admins":true,"force_push":false,"strict":true}
```

## Environments
- preview: 
- production: required_reviewers, branch_policy
- staging: branch_policy

## CodeQL alerts ที่ยังเปิดอยู่: 0

## CI ตรวจอะไรบ้าง
| ชั้น | เครื่องมือ | ผลล่าสุด |
|---|---|---|
| Lint + format | Biome (warning = fail) | 0 error, 0 warning |
| Type | astro check | 0 error |
| Unit + coverage | node --test, gate 75/65/65 | 72 pass; lines 77.7% |
| Build + smoke | astro build, smoke-storefront | pass |
| E2E | Playwright + Supabase local | pass |
| Database | pgTAP 2 ไฟล์ 10 เทส (RLS, ลูกค้าเห็นแค่การจองตัวเอง) | 10/10 |
| Responsive | verify-ui 16 หน้า x 4 ความกว้าง | ไม่มี scroll แนวนอน |
| Visual regression | Playwright screenshots 6 หน้า x desktop/mobile | 12 baselines |
| Accessibility | axe WCAG 2.1 AA (serious/critical) | 0 ปัญหา (ยกเว้น contrast ด้านล่าง) |
| Performance | Lighthouse CI: perf ≥0.8, a11y/BP/SEO ≥0.9, LCP ≤3s, CLS ≤0.1, TBT ≤300ms | pass |
| Code security | CodeQL security-extended | 0 open |
| Dependencies | npm audit + Dependabot alerts/updates | 0 high |
| Secrets | gitleaks (ทั้งประวัติ) | 0 leak |
| Workflow security | actionlint + zizmor; actions pin SHA; persist-credentials false | pass |

## ยังต้องให้เจ้าของตัดสินใจ / ทำเอง
1. **Color contrast:** ส้มแบรนด์ #FF4D0D + ตัวอักษรขาว = 3.3:1 (WCAG AA ต้อง 4.5:1) ตอนนี้รายงานแต่ไม่บล็อก
2. **Preview ต่อ PR:** ใส่ CLOUDFLARE_API_TOKEN ใน environment `preview` แล้วจะทำงานทันที (ตอนนี้ข้ามพร้อมคำเตือน)
3. **Production:** environment `production` สร้างแล้ว (ต้องอนุมัติ, เฉพาะ branch หลัก) แต่ยังไม่มี secret/variable ของระบบจริง
