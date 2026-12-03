import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { currencies, projectMembers, projectPayments, projects } from '@/db/schema';
import { type Actor } from '@/domain/access/permissions';
import { contractBalance } from '@/domain/team-money/payments';
import { rateSource } from '@/server/finance/rates';

/**
 * تسویهٔ عضوِ سابق — دادهٔ نمای «فقط مالی».
 *
 * ⚠️ عمداً **همهٔ** عضویت‌های او را می‌آورد، نه فقط پروژه‌های جاری: پروژه‌های
 * یک عضوِ سابق معمولاً بسته‌اند و اگر فیلتر شوند، ماندهٔ طلبش ناپدید می‌شود.
 */
export async function getSettlement(actor: Actor) {
  const memberships = await db
    .selectDistinct({ projectId: projectMembers.projectId })
    .from(projectMembers)
    .where(eq(projectMembers.userId, actor.id));

  const projectIds = memberships.map((m) => m.projectId);
  if (projectIds.length === 0) return { rows: [], noProjectPayouts: [] };

  const [memberRows, paid, projectRows, currencyRows, noProject, { source }] = await Promise.all([
    db.select({
      projectId: projectMembers.projectId,
      agreed: projectMembers.agreedAmount,
      currencyId: projectMembers.currencyId,
    })
      .from(projectMembers)
      .where(and(
        eq(projectMembers.userId, actor.id),
        inArray(projectMembers.projectId, projectIds),
      ))
      // ترتیبِ ثبت — اولین ردیفِ ارزدار ارزِ قرارداد است (R-TEAM-05).
      .orderBy(asc(projectMembers.id)),

    db.select({
      projectId: projectPayments.projectId,
      amount: projectPayments.amount,
      currencyId: projectPayments.currencyId,
      amountSettled: projectPayments.amountSettled,
      settledCurrencyId: projectPayments.settledCurrencyId,
    })
      .from(projectPayments)
      .where(and(
        eq(projectPayments.userId, actor.id),
        eq(projectPayments.direction, 'member_payout'),
        inArray(projectPayments.projectId, projectIds),
      )),

    db.select({ id: projects.id, title: projects.title, currencyId: projects.currencyId })
      .from(projects).where(inArray(projects.id, projectIds)),

    db.select({ id: currencies.id, code: currencies.code }).from(currencies),

    // پرداخت‌های بدونِ پروژه — فقط‌خواندنی، و اگر نباشد اصلاً نمایش داده نمی‌شود.
    db.select({
      id: projectPayments.id,
      amount: projectPayments.amount,
      paidAt: projectPayments.paidAt,
      note: projectPayments.note,
    })
      .from(projectPayments)
      .where(and(
        eq(projectPayments.userId, actor.id),
        eq(projectPayments.direction, 'member_payout'),
        sql`${projectPayments.projectId} is null`,
      )),
    rateSource(),
  ]);

  const projectBy = new Map(projectRows.map((p) => [p.id, p]));
  const codeOf = new Map(currencyRows.map((c) => [c.id, c.code]));

  return {
    rows: projectIds.map((projectId) => {
      /**
       * ⚠️ همان `contractBalance` ِ صفحهٔ پروژه و «مالیِ من» (ممیزیِ ۲۰۲۶-۱۲):
       * پیش از این توافق‌ها به تفکیکِ ارز و پرداختی‌ها **خام** (بی‌تبدیل) جمع
       * می‌شدند و پرداختِ دلاری از قراردادِ یورویی با عددِ خودش کم می‌شد.
       */
      const balance = contractBalance({
        memberRows: memberRows.filter((m) => m.projectId === projectId)
          .map((m) => ({ agreed: m.agreed ?? '0', currencyId: m.currencyId })),
        payouts: paid.filter((p) => p.projectId === projectId),
        projectCurrencyId: projectBy.get(projectId)?.currencyId ?? null,
        source,
      });
      return {
        projectId,
        // ⚠️ نامِ پروژه برچسبِ ساده است، نه پیوند — عضوِ سابق نباید بتواند
        // داخلِ پروژه برود.
        title: projectBy.get(projectId)?.title ?? `#${projectId}`,
        agreed: balance.agreed.toFixed(2),
        paid: balance.paid.toFixed(2),
        remaining: balance.remaining.toFixed(2),
        currencyCode: balance.currencyId ? (codeOf.get(balance.currencyId) ?? null) : null,
      };
    }),
    noProjectPayouts: noProject.map((p) => ({
      id: p.id,
      amount: Number(p.amount).toFixed(2),
      paidAt: p.paidAt ?? null,
      note: p.note,
    })),
  };
}
