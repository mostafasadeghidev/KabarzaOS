import { describe, it, expect } from 'vitest';
import { GROUP_LOCAL_READS, GROUP_TOOLS, groupTargets, isGroupTool, isMoneyKey, redactForGroup, redactMoney, stripMoneyKeys } from './group-redact';
import { CORE_TOOLS, TOOL_GROUPS } from './tool-groups';

describe('پالایهٔ پول در گروه (۲.۵۷.۰)', () => {
  it('کلیدهای مالی را می‌شناسد و بقیه را نه', () => {
    for (const k of ['price', 'agreedAmount', 'member_payout', 'unitRate', 'finance', 'payments', 'lightenSummary', 'teamMinutes'])
      expect(isMoneyKey(k)).toBe(true);
    for (const k of ['createdAt', 'title', 'deadline', 'dueDate', 'status', 'members', 'separated'])
      expect(isMoneyKey(k)).toBe(false);
  });

  it('در هر عمقی پاک می‌کند و بقیه را نگه می‌دارد', () => {
    const out = JSON.parse(redactMoney(JSON.stringify({
      project: { title: 'A', price: '900', currency: 'EUR' },
      members: [{ name: 'B', agreedAmount: '100', role: 'dev' }],
      finance: { incoming: '1' },
    })));
    expect(out).toEqual({ project: { title: 'A' }, members: [{ name: 'B', role: 'dev' }] });
  });

  it('متنِ ساده دست نمی‌خورد', () => {
    expect(redactMoney('a comment was posted')).toBe('a comment was posted');
  });

  it('stripMoneyKeys — before/after ِ «فعالیت» برای غیرِ مدیرِ مالی', () => {
    expect(stripMoneyKeys({ title: 'سایت', price: '5000', members: [{ userId: 3, agreedAmount: '200' }] }))
      .toEqual({ title: 'سایت', members: [{ userId: 3 }] });
    expect(stripMoneyKeys(null)).toBeNull();
    expect(stripMoneyKeys(true)).toBe(true);
  });
});

describe('دستیار در گروهِ پروژه — فهرستِ سفید', () => {
  it('ابزارهای نشت‌دهنده در فهرست نیستند', () => {
    for (const name of [
      'search', 'list_projects', 'list_message_recipients', 'get_project_full', 'task_form_options',
      'send_message', 'reply_message', 'message_management', 'read_thread', 'list_inbox', 'my_hours',
      'list_my_tasks', 'whoami', 'get_dashboard', 'team_members', 'my_money', 'refer_task', 'tender_bid',
    ]) expect(isGroupTool(name), name).toBe(false);
  });

  it('هر ابزارِ فهرست واقعاً ابزارِ ربات است (پرکاربرد یا دستهٔ پروژه‌ها)', () => {
    for (const name of GROUP_TOOLS) {
      expect(CORE_TOOLS.has(name) || TOOL_GROUPS.projects!.includes(name), name).toBe(true);
    }
  });

  it('خواندنی‌های گروهی همه در فهرست‌اند', () => {
    for (const name of GROUP_LOCAL_READS) expect(GROUP_TOOLS.has(name), name).toBe(true);
  });

  it('شناسه‌های قابلِ سنجش از آرگومان‌ها بیرون می‌آیند', () => {
    expect(groupTargets({ project_id: 3, task_id: 9, depends_on_task_id: 11, review_id: 4, title: 'x' }))
      .toEqual({ projectIds: [3], taskIds: [9, 11], reviewIds: [4] });
    expect(groupTargets({ task_id: '9', depends_on_task_id: null })).toEqual({ projectIds: [], taskIds: [], reviewIds: [] });
  });
});

describe('دستیار در گروهِ پروژه — پالایهٔ خروجی', () => {
  it('تسکِ خصوصی و «پنهان از کارفرما» در هر عمقی حذف می‌شود', () => {
    const out = JSON.parse(redactForGroup(JSON.stringify({
      title: 'P',
      tasks: [
        { id: 1, title: 'ok', private: false },
        { id: 2, title: 'secret', private: true },
        { id: 3, title: 'hidden', clientHidden: true },
      ],
      review: { items: [{ id: 4, isPrivate: true }, { id: 5 }] },
      task: { id: 6, isPrivate: true, title: 'x' },
    })));
    expect(out).toEqual({ title: 'P', tasks: [{ id: 1, title: 'ok', private: false }], review: { items: [{ id: 5 }] } });
  });

  it('نقش‌های مناقصه، شمارهٔ تسک و کلیدهای مالی پاک می‌شوند', () => {
    const out = JSON.parse(redactForGroup(JSON.stringify({
      ref: 'ALZ-3', number: 3, tenderRoles: [{ id: 1 }], price: '9', created: true, taskId: 12,
    })));
    expect(out).toEqual({ created: true, taskId: 12 });
  });

  it('متنِ ساده دست نمی‌خورد', () => {
    expect(redactForGroup('Not found.')).toBe('Not found.');
  });
});
