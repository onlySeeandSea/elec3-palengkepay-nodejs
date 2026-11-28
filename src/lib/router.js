// A small Express-style router built on Node's http module.
// It shows how middleware works: every handler receives (req, res, next)
// and either sends a response or calls next() to pass control along the chain.

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.details = details;
  }
}

const compilePath = (pattern) => {
  const keys = [];
  const source = pattern
    .split('/')
    .map((part) => {
      if (part.startsWith(':')) {
        keys.push(part.slice(1));
        return '([^/]+)';
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp(`^${source}/?$`), keys };
};

export class Router {
  #middleware = [];
  #routes = [];
  #errorHandlers = [];

  use(fn) {
    // Error-handling middleware has four parameters, like in Express.
    (fn.length === 4 ? this.#errorHandlers : this.#middleware).push(fn);
    return this;
  }

  #add(method, pattern, handlers) {
    this.#routes.push({ method, ...compilePath(pattern), handlers });
    return this;
  }

  get(pattern, ...handlers) { return this.#add('GET', pattern, handlers); }
  post(pattern, ...handlers) { return this.#add('POST', pattern, handlers); }
  put(pattern, ...handlers) { return this.#add('PUT', pattern, handlers); }
  delete(pattern, ...handlers) { return this.#add('DELETE', pattern, handlers); }

  #match(method, pathname) {
    let pathMatched = false;
    for (const route of this.#routes) {
      const found = route.regex.exec(pathname);
      if (!found) continue;
      pathMatched = true;
      if (route.method !== method) continue;
      const params = Object.fromEntries(route.keys.map((key, i) => [key, decodeURIComponent(found[i + 1])]));
      return { route, params };
    }
    return { route: null, pathMatched };
  }

  // Returns a function usable with http.createServer(handler).
  handler() {
    return (req, res) => {
      const url = new URL(req.url, 'http://localhost');
      req.path = url.pathname;
      req.query = Object.fromEntries(url.searchParams);
      req.params = {};

      const { route, params, pathMatched } = this.#match(req.method, req.path);
      const chain = [...this.#middleware];
      if (route) {
        req.params = params;
        chain.push(...route.handlers);
      } else if (req.path.startsWith('/api/')) {
        chain.push(() => {
          throw new HttpError(pathMatched ? 405 : 404, pathMatched ? 'Method not allowed' : 'Endpoint not found');
        });
      }

      let index = 0;
      const runError = (err) => {
        const handlers = [...this.#errorHandlers];
        let e = 0;
        const nextError = (innerErr) => {
          const fn = handlers[e++];
          if (!fn) {
            res.statusCode = 500;
            res.end('Internal Server Error');
            return;
          }
          try { fn(innerErr ?? err, req, res, nextError); } catch (thrown) { nextError(thrown); }
        };
        nextError(err);
      };

      const next = (err) => {
        if (err) return runError(err);
        if (res.writableEnded) return undefined;
        const fn = chain[index++];
        if (!fn) {
          return runError(new HttpError(404, 'Not found'));
        }
        try {
          const result = fn(req, res, next);
          // Async handlers return Promises: route their rejections to the error handler.
          if (result && typeof result.then === 'function') {
            result.catch(next);
          }
        } catch (thrown) {
          runError(thrown);
        }
        return undefined;
      };
      next();
    };
  }
}
