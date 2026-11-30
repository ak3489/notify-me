(() => {
  const REMINDERS_KEY = 'reminders';
  const SETTINGS_KEY = 'settings';
  const STATUSES = new Set(['pending', 'done', 'fired']);

  function createId() {
    return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function normalizeUrl(value) {
    const input = String(value ?? '').trim();
    if (!input) return '';

    let url;
    try {
      url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    } catch {
      throw new Error('请输入有效的网页链接，例如 https://example.com');
    }

    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error('只支持 http 或 https 网页链接');
    }
    return url.href;
  }

  function normalizeReminder(input) {
    const title = String(input.title ?? '').trim();
    const remindAt = new Date(input.remindAt);
    if (!title) throw new Error('请填写提醒事项');
    if (!input.remindAt || Number.isNaN(remindAt.getTime())) throw new Error('请选择有效的提醒时间');

    return {
      id: String(input.id || createId()),
      title,
      url: normalizeUrl(input.url),
      remindAt: remindAt.toISOString(),
      status: STATUSES.has(input.status) ? input.status : 'pending',
      createdAt: input.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      firedAt: input.firedAt || null
    };
  }

  function toLocalInputValue(date) {
    const local = new Date(date);
    const offset = local.getTimezoneOffset() * 60_000;
    return new Date(local.getTime() - offset).toISOString().slice(0, 19);
  }

  function formatDateTime(value) {
    return new Intl.DateTimeFormat('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(new Date(value));
  }

  function getHost(url) {
    if (!url) return '';
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  }

  globalThis.ReminderUtils = {
    REMINDERS_KEY,
    SETTINGS_KEY,
    createId,
    normalizeUrl,
    normalizeReminder,
    toLocalInputValue,
    formatDateTime,
    getHost
  };
})();
