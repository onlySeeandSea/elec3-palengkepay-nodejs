import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';

// Event-driven audit trail. Controllers emit events; a listener (a callback)
// appends one line per event to the audit log file without blocking the request.
export const createAuditLog = (file) => {
  const events = new EventEmitter();

  const write = (type, data) => {
    if (!file) return;
    const line = `${new Date().toISOString()} ${type} ${JSON.stringify(data)}\n`;
    fs.mkdir(path.dirname(file), { recursive: true }, (mkdirErr) => {
      if (mkdirErr) return console.warn('[audit] cannot create log folder:', mkdirErr.message);
      fs.appendFile(file, line, (err) => {
        if (err) console.warn('[audit] cannot write log:', err.message);
      });
      return undefined;
    });
  };

  for (const type of ['payment:recorded', 'payment:checkout', 'bills:generated', 'stall:changed', 'lease:changed', 'user:created']) {
    events.on(type, (data) => write(type, data));
  }
  return events;
};
