// Custom middleware: logs method, path, status and response time.
// Listens for the response 'finish' event, so it uses a callback.
export const logger = ({ silent = false } = {}) => (req, res, next) => {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    if (silent) return;
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    console.log(`${req.method} ${req.path} ${res.statusCode} ${ms.toFixed(1)}ms`);
  });
  next();
};
