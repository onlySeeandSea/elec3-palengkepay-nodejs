// Response helpers shared by controllers and middleware.

export const sendJson = (res, status, data) => {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
};

export const sendNoContent = (res) => {
  res.writeHead(204);
  res.end();
};
