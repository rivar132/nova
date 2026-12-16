import { Notification } from 'electron';
import { getDb } from './db';

let push: (n: unknown) => void = () => {};
export const setNotifier = (fn: (n: unknown) => void) => { push = fn; };

export function notify(kind: string, title: string, body = '', os = false) {
  const r = getDb().prepare('INSERT INTO notifications(kind,title,body,created_at) VALUES(?,?,?,?)').run(kind, title, body, Date.now());
  push({ id: r.lastInsertRowid, kind, title, body });
  if (os && Notification.isSupported()) new Notification({ title, body }).show();
  const extra = getDb().prepare('SELECT id FROM notifications ORDER BY id DESC LIMIT -1 OFFSET 200').all() as { id: number }[];
  for (const e of extra) getDb().prepare('DELETE FROM notifications WHERE id=?').run(e.id);
}
export const listNotifications = () => getDb().prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 50').all();
export const markAllRead = () => getDb().prepare('UPDATE notifications SET read=1').run();
export const clearNotifications = () => getDb().prepare('DELETE FROM notifications').run();
