'use server';

import { revalidatePath } from 'next/cache';
import { requireActor } from '@/server/auth';
import {
  addBillingItem, BillingError, deleteBillingItem, saveBillingConfig, updateBillingItem,
} from '@/server/projects/billing';
import { ForbiddenError } from '@/domain/access/guard';
import { FrozenProjectError } from '@/server/projects/authority';

/** اقدام‌های پرداختِ دوره‌ای (۳.۲۱.۰). گاردها همه در سرویس‌اند. */

export interface BillingActionState {
  error?: string;
  ok?: boolean;
}

function message(error: unknown): string {
  if (error instanceof BillingError) return error.userMessage;
  if (error instanceof FrozenProjectError) return 'این پروژه بایگانی/بسته است و تغییر نمی‌پذیرد.';
  if (error instanceof ForbiddenError) return 'اجازهٔ تغییرِ قراردادِ این پروژه را ندارید.';
  return 'ذخیره نشد.';
}

function done(projectId: number): BillingActionState {
  revalidatePath(`/projects/${projectId}`);
  // قیمتِ مشتق روی کارتِ فهرست و داشبورد هم دیده می‌شود.
  revalidatePath('/projects');
  return { ok: true };
}

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '');

export async function saveBillingConfigAction(_prev: BillingActionState, fd: FormData): Promise<BillingActionState> {
  const projectId = Number(fd.get('projectId'));
  if (!Number.isInteger(projectId) || projectId <= 0) return { error: 'پروژه پیدا نشد.' };
  try {
    const actor = await requireActor();
    await saveBillingConfig(actor, projectId, {
      enabled: fd.get('enabled') === '1',
      amount: str(fd, 'amount'),
      interval: str(fd, 'interval'),
      start: str(fd, 'start'),
      end: str(fd, 'end'),
      unitName: str(fd, 'unitName'),
      unitRate: str(fd, 'unitRate'),
      amountFrom: str(fd, 'amountFrom'),
    });
  } catch (error) {
    return { error: message(error) };
  }
  return done(projectId);
}

export async function saveBillingItemAction(_prev: BillingActionState, fd: FormData): Promise<BillingActionState> {
  const projectId = Number(fd.get('projectId'));
  const itemId = Number(fd.get('itemId'));
  if (!Number.isInteger(projectId) || projectId <= 0) return { error: 'پروژه پیدا نشد.' };
  const input = {
    date: str(fd, 'date'),
    quantity: str(fd, 'quantity'),
    amount: str(fd, 'amount'),
    description: str(fd, 'description'),
  };
  try {
    const actor = await requireActor();
    if (Number.isInteger(itemId) && itemId > 0) await updateBillingItem(actor, itemId, input);
    else await addBillingItem(actor, projectId, input);
  } catch (error) {
    return { error: message(error) };
  }
  return done(projectId);
}

export async function deleteBillingItemAction(itemId: number): Promise<BillingActionState> {
  try {
    const actor = await requireActor();
    const projectId = await deleteBillingItem(actor, itemId);
    return done(projectId);
  } catch (error) {
    return { error: message(error) };
  }
}
