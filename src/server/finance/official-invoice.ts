import { and, asc, desc, eq, gt, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { auditLog, company, currencies, invoices, projectClients, projects, users } from '@/db/schema';
import { canManageSection, canViewSection, type Actor } from '@/domain/access/permissions';
import { ForbiddenError, visibleScopes } from '@/domain/access/guard';
import {
  buildInvoice, buildStorno, invoiceProblems, nextSeq, officialNumber,
  type InvoiceDoc, type InvoiceInput, type InvoiceIssuer,
} from '@/domain/finance/official-invoice';
import { issuerName } from '@/domain/finance/invoice';
import { localParts } from '@/domain/scheduler/tick';
import { companyLogoDataUrl } from '@/server/files/service';
import { getSystemConfig } from '@/server/settings/system-service';

/**
 * فاکتورِ رسمی (۳.۳۱.۰) — صدور، فهرست، دیدن و ابطال.
 *
 * ⚠️ فاکتورِ **فرستاده‌شده** نه ویرایش می‌شود نه حذف؛ فقط باطل می‌شود و ابطال هم سندی با
 * شمارهٔ خودش است. فاکتوری که هنوز فرستاده نشده (۳.۳۲.۰) از کارفرما پنهان است و اگر
 * آخرین شماره باشد پاک می‌شود و شماره‌اش آزاد؛ وگرنه فقط باطل می‌شود تا جای خالی نماند.
 * شماره داخلِ همان تراکنشی گرفته می‌شود که سند را ثبت می‌کند، پس
 * شکستِ ذخیره شماره را نمی‌سوزاند و بینِ شماره‌ها جای خالی نمی‌ماند.
 */

export class InvoiceError extends Error {
  /** متن‌ها کلیدِ ترجمه‌اند. */
  constructor(public problems: string[]) { super(problems.join(' · ')); }
}

/** شناسهٔ قفلِ شماره‌گذاری — دو صدورِ هم‌زمان نباید یک شماره بگیرند. */
const NUMBER_LOCK = 73_310_091;

async function projectFor(actor: Actor, projectId: number) {
  const [row] = await db.select({
    id: projects.id, title: projects.title, scope: projects.scope, price: projects.price, regDate: projects.regDate,
    currencyCode: currencies.code, currencyDecimals: currencies.decimals, currencyId: projects.currencyId,
  }).from(projects).leftJoin(currencies, eq(currencies.id, projects.currencyId))
    .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)));
  if (!row || !visibleScopes(actor).includes(row.scope)) throw new ForbiddenError('project.not_found');
  return row;
}

/** همان گاردِ صورت‌حساب: مدیرِ مالی یا مدیرِ پروژه‌ها. */
export function canIssueInvoice(actor: Actor): boolean {
  return canManageSection(actor, 'finance') || canManageSection(actor, 'projects');
}

/** دیدن: هر کس صورت‌حسابِ پروژه را می‌بیند — بخشِ مالی، مدیرِ پروژه‌ها، یا کارفرمای همین پروژه. */
async function assertCanRead(actor: Actor, projectId: number): Promise<{ staff: boolean }> {
  if (canViewSection(actor, 'finance') || canManageSection(actor, 'projects')) return { staff: true };
  const [row] = await db.select({ id: projectClients.id }).from(projectClients)
    .where(and(eq(projectClients.projectId, projectId), eq(projectClients.userId, actor.id)));
  if (!row) throw new ForbiddenError('finance.view');
  return { staff: false };
}

async function companyRow() {
  const [[row], system] = await Promise.all([
    db.select().from(company).where(eq(company.id, 1)),
    getSystemConfig(),
  ]);
  const issuer: InvoiceIssuer = {
    name: issuerName(row?.name ?? '', system.brandName),
    address: row?.address ?? '', taxId: row?.taxId ?? '', vatId: row?.vatId ?? '',
    email: row?.email ?? '', phone: row?.phone ?? '', website: row?.website ?? '',
    bank: row?.bank ?? '', footer: row?.invoiceFooter ?? '',
    // ⚠️ فایلِ خراب یا ذخیره‌گاهِ قطع نباید جلوی صدور را بگیرد.
    logo: await companyLogoDataUrl().catch(() => null),
  };
  return { row, issuer, today: localParts(new Date(), system.timezone || 'UTC').date };
}

export interface IssuedInvoice {
  id: number;
  number: string;
  issuedOn: string;
  dueOn: string | null;
  gross: string;
  currency: { code: string; decimals: number };
  kind: 'invoice' | 'storno';
  cancelled: boolean;
  /** به مشتری فرستاده شده. کارفرما فقط همین‌ها را می‌گیرد. */
  sent: boolean;
  /** شمارهٔ سندِ مقابل: فاکتورِ باطل‌شده یا سندِ ابطالش. */
  relatedNumber: string | null;
}

export async function listInvoices(actor: Actor, projectId: number): Promise<IssuedInvoice[]> {
  await projectFor(actor, projectId);
  const { staff } = await assertCanRead(actor, projectId);
  const rows = await db.select({
    id: invoices.id, number: invoices.number, issuedOn: invoices.issueDate, dueOn: invoices.dueDate,
    gross: invoices.amountGross, cancelsId: invoices.cancelsId, cancelledAt: invoices.cancelledAt, sentAt: invoices.sentAt,
    // ⚠️ فقط ارز از عکسِ سند — خودِ عکس لوگو را هم دارد و سنگین است.
    currency: sql<{ code: string; decimals: number }>`${invoices.snapshot}->'currency'`,
  }).from(invoices)
    .where(and(
      eq(invoices.projectId, projectId), eq(invoices.direction, 'outgoing'), isNotNull(invoices.seq),
      staff ? undefined : isNotNull(invoices.sentAt),
    ))
    .orderBy(desc(invoices.id));
  return rows.map((r) => ({
    id: r.id, number: r.number ?? '', issuedOn: r.issuedOn ?? '', dueOn: r.dueOn, gross: r.gross,
    currency: r.currency, kind: r.cancelsId ? 'storno' : 'invoice', cancelled: r.cancelledAt !== null, sent: r.sentAt !== null,
    relatedNumber: (r.cancelsId
      ? rows.find((x) => x.id === r.cancelsId)
      : rows.find((x) => x.cancelsId === r.id))?.number ?? null,
  }));
}

export async function getIssuedInvoice(actor: Actor, projectId: number, invoiceId: number) {
  await projectFor(actor, projectId);
  const { staff } = await assertCanRead(actor, projectId);
  const [row] = await db.select({
    snapshot: invoices.snapshot, cancelledAt: invoices.cancelledAt, cancelsId: invoices.cancelsId,
    sentAt: invoices.sentAt, seqYear: invoices.seqYear, seq: invoices.seq,
  })
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.projectId, projectId), eq(invoices.direction, 'outgoing')));
  if (!row?.snapshot || (!staff && !row.sentAt)) return null;
  const pending = !row.sentAt && !row.cancelledAt && !row.cancelsId;
  return {
    doc: row.snapshot, cancelled: row.cancelledAt !== null, isStorno: row.cancelsId !== null,
    sent: row.sentAt !== null, deletable: pending && await isLastNumber(db, row.seqYear, row.seq),
  };
}

/** آخرین شمارهٔ داده‌شده است؟ فقط حذفِ همان جای خالی نمی‌گذارد. */
async function isLastNumber(conn: Pick<typeof db, 'select'>, year: number | null, seq: number | null): Promise<boolean> {
  if (year === null || seq === null) return false;
  const [later] = await conn.select({ id: invoices.id }).from(invoices)
    .where(or(gt(invoices.seqYear, year), and(eq(invoices.seqYear, year), gt(invoices.seq, seq)))).limit(1);
  return !later;
}

/** دادهٔ فرمِ صدور: مشخصاتِ شرکت، پیش‌فرض‌های مالیات و آخرین نشانیِ همین مشتری. */
export async function invoiceFormData(actor: Actor, projectId: number) {
  if (!canIssueInvoice(actor)) throw new ForbiddenError('finance.manage');
  const project = await projectFor(actor, projectId);
  const { row, issuer, today } = await companyRow();
  const clients = await db.select({ id: users.id, name: users.name }).from(projectClients)
    .innerJoin(users, eq(users.id, projectClients.userId))
    .where(eq(projectClients.projectId, projectId)).orderBy(asc(projectClients.id));

  const snapshotOf = { snapshot: invoices.snapshot };
  const active = await db.select({
    number: invoices.number, gross: invoices.amountGross,
    lines: sql<InvoiceDoc['lines']>`${invoices.snapshot}->'lines'`,
  }).from(invoices).where(and(
    eq(invoices.projectId, projectId), eq(invoices.direction, 'outgoing'),
    isNotNull(invoices.seq), isNull(invoices.cancelsId), isNull(invoices.cancelledAt),
  ));
  // آخرین فاکتورِ همین پروژه، وگرنه آخرین فاکتورِ پروژه‌ای دیگر از همین کارفرما.
  const own = () => db.select(snapshotOf).from(invoices)
    .where(and(eq(invoices.projectId, projectId), isNotNull(invoices.snapshot))).orderBy(desc(invoices.id)).limit(1);
  const sameClient = () => clients.length === 0 ? Promise.resolve([]) : db.select(snapshotOf).from(invoices)
    .innerJoin(projectClients, eq(projectClients.projectId, invoices.projectId))
    .innerJoin(projects, eq(projects.id, invoices.projectId))
    .where(and(
      eq(projectClients.userId, clients[0]!.id), isNotNull(invoices.snapshot),
      // ⚠️ نشانیِ پروژهٔ خصوصی به کسی که آن را نمی‌بیند نرود.
      actor.privateAccess ? undefined : eq(projects.scope, 'company'),
    )).orderBy(desc(invoices.id)).limit(1);
  const last = ((await own())[0] ?? (await sameClient())[0])?.snapshot ?? null;

  return {
    project: { id: project.id, title: project.title, regDate: project.regDate },
    currency: { code: project.currencyCode ?? '', decimals: project.currencyDecimals ?? 2 },
    issuer,
    today,
    recipient: last?.recipient ?? { name: clients.map((c) => c.name).join('، '), address: '', vatId: '' },
    lang: last?.lang ?? ('de' as const),
    defaults: {
      vatMode: row?.vatMode ?? '',
      vatRate: row?.vatRate ?? '0',
      vatNote: row?.vatNote ?? '',
      pricesIncludeVat: row?.pricesIncludeVat ?? false,
      dueDays: row?.invoiceDueDays ?? 14,
    },
    previous: active.map((a) => ({ number: a.number ?? '', gross: a.gross })),
    /** هزینه‌هایی که در فاکتورِ معتبرِ دیگری آمده‌اند. */
    invoicedPaymentIds: active.flatMap((a) => a.lines.map((l) => l.paymentId).filter((x): x is number => typeof x === 'number')),
    /** جمعِ کاری (بی هزینه‌ها) که تا حالا فاکتور شده — برای پیشنهادِ مبلغِ مانده. */
    invoicedWork: active.flatMap((a) => a.lines).filter((l) => l.kind !== 'expense').reduce((s, l) => s + Number(l.amount), 0),
  };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function lockNumbers(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock(${NUMBER_LOCK})`);
}

async function takeNumber(tx: Tx, today: string, prefix: string, start: number) {
  await lockNumbers(tx);
  const year = Number(today.slice(0, 4));
  const [agg] = await tx.select({
    max: sql<number | null>`max(${invoices.seq}) filter (where ${invoices.seqYear} = ${year})`.mapWith((v) => (v === null ? null : Number(v))),
    n: sql<number>`count(${invoices.seq})`.mapWith(Number),
  }).from(invoices);
  const seq = nextSeq(agg?.max ?? null, (agg?.n ?? 0) > 0, start);
  return { year, seq, number: officialNumber(prefix, year, seq) };
}

async function insertDoc(tx: Tx, actor: Actor, projectId: number, currencyId: number | null, doc: InvoiceDoc,
  num: { year: number; seq: number }, cancelsId: number | null, sentAt: Date | null = null): Promise<number> {
  const [row] = await tx.insert(invoices).values({
    direction: 'outgoing', number: doc.number, issueDate: doc.issuedOn, dueDate: doc.dueOn, currencyId,
    amountNet: doc.totals.net, amountVat: doc.totals.vat, amountGross: doc.totals.gross,
    projectId, status: 'confirmed', seqYear: num.year, seq: num.seq, snapshot: doc, cancelsId, sentAt, createdBy: actor.id,
  }).returning({ id: invoices.id });
  await tx.insert(auditLog).values({
    actorType: 'user', actorId: actor.id, action: cancelsId ? 'invoice.cancel' : 'invoice.issue',
    objectType: 'project', objectId: projectId, before: null,
    after: { number: doc.number, amount: doc.totals.gross, ...(doc.cancels ? { cancels: doc.cancels.number } : {}) },
  });
  return row!.id;
}

export async function issueInvoice(actor: Actor, projectId: number, input: InvoiceInput): Promise<number> {
  if (!canIssueInvoice(actor)) throw new ForbiddenError('finance.manage');
  const project = await projectFor(actor, projectId);
  const { row, issuer, today } = await companyRow();
  if (!project.currencyCode) throw new InvoiceError(['پروژه ارز ندارد؛ اول ارزِ پروژه را مشخص کنید.']);
  const currency = { code: project.currencyCode, decimals: project.currencyDecimals ?? 2 };
  const problems = invoiceProblems(input, issuer, currency.decimals);
  if (problems.length > 0) throw new InvoiceError(problems);

  return db.transaction(async (tx) => {
    const num = await takeNumber(tx, today, row?.invoicePrefix ?? 'RE-', row?.invoiceStart ?? 1);
    const doc = buildInvoice(input, { number: num.number, issuedOn: today, project: project.title, currency, issuer });
    return insertDoc(tx, actor, projectId, project.currencyId, doc, num, null);
  });
}

export async function cancelInvoice(actor: Actor, projectId: number, invoiceId: number): Promise<number> {
  if (!canIssueInvoice(actor)) throw new ForbiddenError('finance.manage');
  await projectFor(actor, projectId);
  const { row, today } = await companyRow();
  return db.transaction(async (tx) => {
    const num = await takeNumber(tx, today, row?.invoicePrefix ?? 'RE-', row?.invoiceStart ?? 1);
    // ⚠️ پس از قفل خوانده می‌شود تا دو ابطالِ هم‌زمان دو سند نسازند.
    const [target] = await tx.select().from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.projectId, projectId), eq(invoices.direction, 'outgoing')));
    if (!target?.snapshot) throw new InvoiceError(['فاکتور پیدا نشد.']);
    if (target.cancelsId) throw new InvoiceError(['سندِ ابطال را نمی‌شود باطل کرد.']);
    if (target.cancelledAt) throw new InvoiceError(['این فاکتور پیش‌تر باطل شده است.']);
    await tx.update(invoices).set({ cancelledAt: new Date(), updatedAt: new Date() }).where(eq(invoices.id, invoiceId));
    const doc = buildStorno(target.snapshot, { number: num.number, issuedOn: today });
    // فاکتوری که کارفرما هیچ‌وقت ندیده، سندِ ابطالش را هم نمی‌بیند.
    return insertDoc(tx, actor, projectId, target.currencyId, doc, num, invoiceId, target.sentAt ? new Date() : null);
  });
}

/** ⚠️ زیرِ همان قفلِ شماره‌گذاری — حذف، ابطال و «فرستاده شد» ِ هم‌زمان نباید از کنارِ هم رد شوند. */
async function pendingInvoice(tx: Tx, projectId: number, invoiceId: number) {
  await lockNumbers(tx);
  const [target] = await tx.select().from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.projectId, projectId), eq(invoices.direction, 'outgoing')));
  if (!target?.snapshot || target.cancelsId) throw new InvoiceError(['فاکتور پیدا نشد.']);
  if (target.cancelledAt) throw new InvoiceError(['این فاکتور پیش‌تر باطل شده است.']);
  if (target.sentAt) throw new InvoiceError(['این فاکتور پیش‌تر به مشتری فرستاده شده است.']);
  return target;
}

export async function markInvoiceSent(actor: Actor, projectId: number, invoiceId: number): Promise<void> {
  if (!canIssueInvoice(actor)) throw new ForbiddenError('finance.manage');
  await projectFor(actor, projectId);
  await db.transaction(async (tx) => {
    const target = await pendingInvoice(tx, projectId, invoiceId);
    await tx.update(invoices).set({ sentAt: new Date(), updatedAt: new Date() }).where(eq(invoices.id, invoiceId));
    await tx.insert(auditLog).values({
      actorType: 'user', actorId: actor.id, action: 'invoice.sent', objectType: 'project', objectId: projectId,
      before: null, after: { number: target.number, amount: target.amountGross },
    });
  });
}

export async function deleteInvoice(actor: Actor, projectId: number, invoiceId: number): Promise<void> {
  if (!canIssueInvoice(actor)) throw new ForbiddenError('finance.manage');
  await projectFor(actor, projectId);
  await db.transaction(async (tx) => {
    const target = await pendingInvoice(tx, projectId, invoiceId);
    if (!await isLastNumber(tx, target.seqYear, target.seq)) {
      throw new InvoiceError(['بعد از این فاکتور شمارهٔ دیگری صادر شده است؛ به‌جای حذف، باطلش کنید.']);
    }
    await tx.delete(invoices).where(eq(invoices.id, invoiceId));
    await tx.insert(auditLog).values({
      actorType: 'user', actorId: actor.id, action: 'invoice.delete', objectType: 'project', objectId: projectId,
      before: { number: target.number, amount: target.amountGross }, after: null,
    });
  });
}
