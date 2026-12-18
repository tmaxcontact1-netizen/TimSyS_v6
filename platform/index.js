'use strict';
const path = require('path');
const fs = require('fs');
const CONFIG_FILE = path.join(__dirname, 'config', 'session-policy.json');

// Bypass modes: TEST or DEV_MODE
const IS_TEST = process.env.NODE_ENV === 'test' || process.argv.includes('jest') || process.argv.includes('coverage');
const IS_DEV = process.env.DEV_MODE === '1' || process.env.DEV_MODE === 'true';
const IS_DESKTOP = typeof process.env.TIMSYS_DESKTOP_TOKEN === 'string' && process.env.TIMSYS_DESKTOP_TOKEN.length >= 32;

if (IS_DESKTOP) {
  console.log('Desktop-managed mode active');
} else if (IS_DEV) {
  console.log('⚠ DEV MODE active — skipping config check');
} else if (!IS_TEST && !fs.existsSync(CONFIG_FILE)) {
  console.error('\n[ERROR] Initial setup not completed.');
  console.error('Run: node deploy/setup-wizard.js');
  console.error('This wizard must be completed before first deployment.\n');
  console.error('Alternatively, set DEV_MODE=1 for development.');
  process.exit(1);
} else if (!IS_TEST && fs.existsSync(CONFIG_FILE)) {
  const config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  // Verify integrity — hash excludes the hash field itself
  const crypto = require('crypto');
  const configForHash = Object.assign({}, config);
  delete configForHash.hash;
  const currentHash = crypto.createHash('sha256').update(JSON.stringify(configForHash, null, 2)).digest('hex');
  if (currentHash !== config.hash) {
    console.error('[ERROR] Config file tampered. Integrity check failed.');
    process.exit(1);
  }
  console.log('✓ Configuration verified:', config.admin.adminName, '-', new Date(config.timestamp).toLocaleString());
} else if (IS_TEST) {
  console.log('ℹ Test mode - skipping config check');
}

const http = require('http');
const crypto = require('crypto');

const { runMigrations, verifyTables } = require('./shared/migration-runner');
const moduleRegistry = require('./shared/registry/moduleRegistry');
const routeRegistry = require('./shared/registry/routeRegistry');
const functionRegistry = require('./shared/registry/functionRegistry');
const dependencyGraph = require('./shared/registry/dependencyGraph');
const discover = require('./shared/pipeline/discover');
const validate = require('./shared/pipeline/validate');
const register = require('./shared/pipeline/register');
const resolveStage = require('./shared/pipeline/resolve');
const wire = require('./shared/pipeline/wire');
const boot = require('./shared/pipeline/boot');
const unstage = require('./shared/pipeline/unstage');
const log = require('./shared/services/log');
const ratelimit = require("./shared/services/ratelimit");
const validation = require("./shared/services/validate");
const auth = require('./shared/services/auth');
const passwordChangeRequired = require('./shared/middleware/passwordChangeRequired');
const metrics = require('./shared/services/metrics');
const session = require('./shared/services/session');
const db = require('./shared/services/db');
const audit = require('./shared/services/audit');
const decisionLog = require('./shared/services/decision_log');
const eventStore = require('./shared/services/event_store');
const sse = require('./shared/services/sse');
const events = require('./shared/services/events');
const worldModel = require('./shared/services/world_model');
const worldBackfill = require('./shared/services/world_model/backfill');
const intelligenceScheduler = require('./shared/services/intelligence/scheduler');

var contextRegistry = {};
var wiredModules = [];
var persistPublishedEvent = function(channel, payload) {
  eventStore.persist(channel, payload);
  var owner = payload && payload.__module || 'platform';
  metrics.increment('platform.module.events_total', { module: owner });
  metrics.gauge('platform.module.last_activity', Date.now(), { module: owner });
};
var projectPublishedEvent = function(channel, payload) { worldModel.project(channel, payload); };

var CORS_ORIGINS = (process.env.CORS_ORIGINS || '').split(',').map(function(s) { return s.trim(); }).filter(Boolean);
var RATE_LIMIT_WINDOW = 60000;
var RATE_LIMIT_DEFAULT = parseInt(process.env.RATE_LIMIT_DEFAULT, 10) || 100;
var RATE_LIMIT_ADMIN = parseInt(process.env.RATE_LIMIT_ADMIN, 10) || 500;

async function bootPlatform() {
  log.info('=== Platform Boot Starting ===');

  metrics.start();
  audit.start();
  session.start();

  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    log.error('JWT_SECRET environment variable must be set with at least 32 characters');
    log.error('Example: export JWT_SECRET="your-long-secret-key-at-least-32-chars"');
    throw new Error('JWT_SECRET not set or too short (minimum 32 characters)');
  }

  log.info('Services initialized');
  sse.initSSE();
  log.info('SSE service initialized');

  await runMigrations();
  verifyTables();
  log.info('Migrations complete');

  events.unsubscribeGlobal(persistPublishedEvent);
  events.subscribeGlobal(persistPublishedEvent);
  events.unsubscribeGlobal(projectPublishedEvent);
  events.subscribeGlobal(projectPublishedEvent);
  log.info('Durable domain event capture initialized');

  db.query('DELETE FROM module_registry');
  db.query('DELETE FROM route_registry');
  db.query('DELETE FROM function_registry');
  db.query('DELETE FROM capability_registry');
  db.query('DELETE FROM schema_registry');
  log.info('Registries cleared');

  var discovered = discover();
  log.info('Discovered ' + discovered.length + ' module(s)', { modules: discovered.map(function(d) { return d.name; }) });

  var validated = discovered.map(function(d) { return validate(d); });
  log.info(validated.length + ' module(s) validated');

  var registered = validated.map(function(d) { return register(d); });
  log.info(registered.length + ' module(s) registered');

  resolveStage(registered);
  log.info('Dependencies resolved');

  var bootOrder = dependencyGraph.computeBootOrder();
  log.info('Boot order: ' + bootOrder.join(' -> '));

  var wired = registered.map(function(d) { return wire(d); });
  wiredModules = wired;
  log.info(wired.length + ' module(s) wired');

  for (var w = 0; w < wired.length; w++) {
    var ctx = wired[w].ctx;
    ctx.audit = audit;
    ctx.decisionLog = decisionLog;
    ctx.eventStore = eventStore;
    ctx.sse = sse;
    // Only the assistant's explicitly allowed read routes reach this boundary.
    // Recheck the route permission here and execute with the owning module's context.
    ctx.readAssistantRoute = async function(route, request) {
      if (route.method !== 'GET' || !route.permissions?.some(p => auth.checkPerm(request.user, p))) throw new Error('AI_FORBIDDEN');
      const fn = functionRegistry.get(route.handler);
      const target = contextRegistry[fn?.module];
      if (!target || typeof fn?.implementation !== 'function') throw new Error('AI_SOURCE_UNAVAILABLE');
      return fn.implementation(request, target);
    };
    contextRegistry[wired[w].manifest.name] = ctx;
  }

  var bootResults = boot(wired);
  var bootedCount = bootResults.filter(function(r) { return r.status === 'booted'; }).length;
  var failedCount = bootResults.filter(function(r) { return r.status === 'failed'; }).length;
  log.info('Boot results: ' + bootedCount + ' booted, ' + failedCount + ' failed');

  if (bootResults.some(function(r) { return r.status === 'failed'; })) {
    var failedNames = bootResults.filter(function(r) { return r.status === 'failed'; }).map(function(r) { return r.name; });
    log.error('Platform boot failed due to module boot errors', { failed: failedNames });
    for (var mod of wired) {
      if (bootResults.find(function(r) { return r.name === mod.manifest.name && r.status === 'booted'; })) {
        unstage(mod);
      }
    }
    throw new Error('Platform boot failed: ' + failedNames.join(', '));
  }

  var backfillResult = worldBackfill.run();
  log.info('World model backfill complete', backfillResult);
  intelligenceScheduler.start();
  log.info('Intelligence scheduler initialized');

  log.info('=== Platform Boot Complete ===');

  var server = createServer();
  var port = process.env.PORT !== undefined ? parseInt(process.env.PORT, 10) : 3000;

  return new Promise(function(resolve, reject) {
    server.listen(port, '127.0.0.1', function() {
      log.info('HTTP server listening on port ' + port);
      var events = require('./shared/services/events');
      events.publish('platform.ready', { timestamp: Date.now() });
      resolve(server);
    });
    server.on('error', reject);
  });
}

function matchRoute(pattern, pathname) {
  if (pattern === pathname) return { params: {} };

  if (pattern.includes(':')) {
    var paramNames = [];
    var regexPattern = pattern.replace(/:(\w+)/g, function(_, name) {
      paramNames.push(name);
      return '([^/]+)';
    });
    var regex = new RegExp('^' + regexPattern + '$');
    var match = pathname.match(regex);
    if (match) {
      var params = {};
      paramNames.forEach(function(name, i) {
        params[name] = decodeURIComponent(match[i + 1]);
      });
      return { params: params };
    }
  }

  return null;
}

function corsMiddleware(req, res) {
  var origin = req.headers.origin;
  if (CORS_ORIGINS.indexOf('*') !== -1) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else if (origin && CORS_ORIGINS.indexOf(origin) !== -1) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Max-Age', '86400');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return false;
  }
  return true;
}

function httpsRedirectMiddleware(req, res) {
  const NODE_ENV = process.env.NODE_ENV || 'development';
  const HTTPS_ENABLED = process.env.HTTPS_ENABLED === 'true';
  const xForwardedProto = req.headers['x-forwarded-proto'];

  if (NODE_ENV === 'production' && HTTPS_ENABLED) {
    const proto = xForwardedProto ? xForwardedProto.split(',')[0].trim() : (req.connection?.encrypted ? 'https' : 'http');

    if (proto !== 'https') {
      const host = req.headers.host;
      res.writeHead(301, { 'Location': 'https://' + host + req.url });
      res.end();
      return false;
    }
  }
  return true;
}

function cookieParserMiddleware(req) {
  req.cookies = {};
  var cookieHeader = req.headers.cookie;
  if (!cookieHeader) return;
  var pairs = cookieHeader.split(';');
  for (var i = 0; i < pairs.length; i++) {
    var pair = pairs[i].trim().split('=');
    if (pair.length === 2) {
      req.cookies[decodeURIComponent(pair[0])] = decodeURIComponent(pair[1]);
    }
  }
}

function csrfMiddleware(req, res) {
  var stateChanging = ['POST', 'PUT', 'PATCH', 'DELETE'];
  if (stateChanging.indexOf(req.method.toUpperCase()) === -1) return true;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    return true;
  }

  if (!req.headers['x-requested-with'] || req.headers['x-requested-with'] !== 'XMLHttpRequest') {
    respond(res, 403, {
      success: false,
      error: { code: 'CSRF_VALIDATION_FAILED', message: 'CSRF token missing: X-Requested-With header required for cookie-based requests' },
    });
    return false;
  }
  return true;
}

function authenticationMiddleware(req, res, route) {
  if (!route.auth_required) return true;

  var authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    respond(res, 401, {
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
    });
    return false;
  }

  try {
    var token = authHeader.split(' ')[1];
    var payload = auth.verifyToken(token);
    var permissions = payload.permissions || [];
    var derivedRole = payload.role || (permissions.indexOf('admin:*') !== -1 ? 'developer' : 'viewer');
    req.user = { id: payload.userId, permissions: permissions, role: derivedRole, mustChangePassword: payload.mustChangePassword || false };
    return true;
  } catch (err) {
    respond(res, 401, {
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Invalid or expired token' },
    });
    return false;
  }
}

function authorizationMiddleware(req, res, route) {
  if (!route.permissions || route.permissions.length === 0) {
    return true;
  }

  for (var i = 0; i < route.permissions.length; i++) {
    if (auth.checkPerm(req.user, route.permissions[i])) {
      return true;
    }
  }

  respond(res, 403, {
    success: false,
    error: { code: 'FORBIDDEN', message: 'Insufficient permissions for this resource' },
  });
  return false;
}

function sanitizationMiddleware(req) {
  if (req.body && typeof req.body === 'object') req.body = validation.sanitize(req.body);
  if (req.query && typeof req.query === 'object') req.query = validation.sanitize(req.query);
  return true;
}

function rateLimitMiddleware(req, res) {
  var ip = req.socket.remoteAddress || "unknown";
  var userId = req.user ? req.user.id : ip;
  var limit = RATE_LIMIT_DEFAULT;
  if (req.user && req.user.permissions) {
    if (req.user.permissions.indexOf("admin:*") !== -1) {
      limit = RATE_LIMIT_ADMIN;
    }
  }
  var key = ratelimit.getKey(userId, limit);
  var result = ratelimit.recordRequest(key, RATE_LIMIT_WINDOW, limit);
  res.setHeader("X-RateLimit-Limit", String(limit));
  res.setHeader("X-RateLimit-Remaining", String(Math.max(0, result.remaining)));
  res.setHeader("X-RateLimit-Reset", String(result.resetAt));
  if (!result.allowed) {
    respond(res, 429, { success: false, error: { code: "RATE_LIMIT_EXCEEDED", message: "Rate limit exceeded. Try again in " + Math.ceil((result.resetAt - Date.now()) / 1000) + " seconds." } });
    return false;
  }
  return true;
}

function shutdownPlatform(server) {
  return new Promise(function(resolve) {
    async function cleanup() {
      sse.shutdown();
      intelligenceScheduler.stop();
      metrics.stop();
      audit.stop();
      session.stop();
      events.unsubscribeGlobal(persistPublishedEvent);
      events.unsubscribeGlobal(projectPublishedEvent);
      for (const mod of wiredModules) if(mod.ctx?.wardrobe) await mod.ctx.wardrobe.close();
      var reversed = wiredModules.slice().reverse();
      for (var i = 0; i < reversed.length; i++) {
        try { unstage(reversed[i]); } catch (err) { log.error('Shutdown teardown failed: ' + reversed[i].manifest.name, { error: err.message }); }
      }
      try { if (typeof db.close === 'function') db.close(); } catch (err) {}
      wiredModules = [];
      contextRegistry = {};
      resolve();
    }
    if (server) { server.close(cleanup); } else { cleanup(); }
  });
}

function createServer() {
  return http.createServer(async function(req, res) {
    var start = Date.now();
    var parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    var principalPrefix='/api/timsys/v1/apps/principaled/backend/1.0.0';
    var principalRequest=parsedUrl.pathname.startsWith(principalPrefix+'/');
    if(principalRequest){parsedUrl.pathname=parsedUrl.pathname.slice(principalPrefix.length);req.url=parsedUrl.pathname+parsedUrl.search;}
    var pathname = parsedUrl.pathname;
    var query = Object.fromEntries(parsedUrl.searchParams.entries());
    var method = req.method.toUpperCase();

    if (!corsMiddleware(req, res)) return;

    if (!httpsRedirectMiddleware(req, res)) return;

    metrics.increment('http.requests_total', { method: method, path: pathname });

    try {
      cookieParserMiddleware(req);

      if (!csrfMiddleware(req, res)) return;

      var route = null;
      var routeParams = {};

      for (var i = 0; i < routeRegistry.getAll().length; i++) {
        var r = routeRegistry.getAll()[i];
        if (r.method !== method) continue;
        var match = matchRoute(r.path, pathname);
        if (match) {
          route = r;
          routeParams = match.params;
          break;
        }
      }

      // Pinned contract metadata; operations retain original authentication and permissions.
      if(principalRequest && pathname==='/contract' && method==='GET'){respond(res,200,require('./contracts/principaled-http-v1.json'));return;}
      // Health check endpoint
      if (pathname === '/health' && method === 'GET') {
        respond(res, 200, { status: 'healthy', timestamp: Date.now() });
        return;
      }

      // Development-only login endpoint.
      if (pathname === '/api/auth/dev-login' && method === 'POST' && (IS_DEV || IS_TEST)) {
        var jwtLib = require('jsonwebtoken');
        var devToken = jwtLib.sign({
          userId: 'a74855d7-9876-448e-9fb5-e9595beb843f',
          permissions: ['admin:users:read','admin:users:write','admin:*'],
          sessionId: 'dev-' + Date.now(),
          mustChangePassword: false
        }, process.env.JWT_SECRET, { expiresIn: '24h' });
        respond(res, 200, {
          success: true,
          token: devToken,
          user: {
            id: 'a74855d7-9876-448e-9fb5-e9595beb843f',
            username: 'admin',
            email: 'admin@timsys.local',
            permissions: ['admin:users:read','admin:users:write','admin:*']
          }
        });
        return;
      }

      if (route) metrics.increment('platform.module.requests_total', { module: route.moduleName });

      // The desktop launcher exchanges its process-private bootstrap token for a short-lived JWT.
      if (pathname === '/api/auth/desktop-session' && method === 'POST') {
        var suppliedDesktopToken = req.headers['x-timsys-desktop-token'];
        var expectedDesktopToken = process.env.TIMSYS_DESKTOP_TOKEN;
        var remoteAddress = req.socket.remoteAddress || '';
        var isLoopback = remoteAddress === '127.0.0.1' || remoteAddress === '::1' || remoteAddress === '::ffff:127.0.0.1';
        var tokenMatches = typeof suppliedDesktopToken === 'string' && typeof expectedDesktopToken === 'string' &&
          suppliedDesktopToken.length === expectedDesktopToken.length &&
          crypto.timingSafeEqual(Buffer.from(suppliedDesktopToken), Buffer.from(expectedDesktopToken));
        if (!isLoopback || !tokenMatches) {
          respond(res, 401, { success: false, error: { code: 'UNAUTHORIZED', message: 'Desktop authorization failed' } });
          return;
        }
        var desktopJwt = require('jsonwebtoken').sign({
          userId: 'local-desktop-owner', permissions: ['admin:*'],
          sessionId: 'desktop-' + crypto.randomUUID(), mustChangePassword: false
        }, process.env.JWT_SECRET, { expiresIn: '24h' });
        respond(res, 200, {
          success: true, token: desktopJwt,
          user: { id: 'local-desktop-owner', username: 'local-owner', email: '', permissions: ['admin:*'] }
        });
        return;
      }

      // Auth me endpoint
      if (pathname === '/api/auth/me' && method === 'GET') {
        var authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
          respond(res, 401, { success: false, error: { code: 'UNAUTHORIZED', message: 'No token' } });
          return;
        }
        try {
          var decoded = auth.verifyToken(authHeader.split(' ')[1]);
          respond(res, 200, {
            success: true,
            user: {
              id: decoded.userId,
              username: 'admin',
              email: 'admin@timsys.local',
              permissions: decoded.permissions
            }
          });
        } catch (e) {
          respond(res, 401, { success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid token' } });
        }
        return;
      }

      if (!route) {
        if (method === 'GET' && process.env.TIMSYS_LAUNCHER_DIST) {
          var staticRoot = path.resolve(process.env.TIMSYS_LAUNCHER_DIST);
          // Only declared launcher page shapes receive the SPA shell. Missing API
          // endpoints and assets must retain their real 404 responses.
          var launcherPage = /^\/(?:assistant|login(?:\/[A-Za-z0-9_-]+)?|modules|app\/[A-Za-z0-9_-]+(?:\/modules)?)\/?$/.test(pathname);
          var requestedAsset = pathname === '/assistant' && fs.existsSync(path.join(staticRoot, 'assistant.html')) ? 'assistant.html' : pathname === '/' || launcherPage ? 'index.html' : pathname.replace(/^\/+/, '');
          var staticFile = path.resolve(staticRoot, requestedAsset);
          if (staticFile.startsWith(staticRoot + path.sep) && fs.existsSync(staticFile) && fs.statSync(staticFile).isFile()) {
            var extension = path.extname(staticFile).toLowerCase();
            var contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
            res.writeHead(200, {
              'Content-Type': contentTypes[extension] || 'application/octet-stream',
              'Cache-Control': extension === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable'
            });
            fs.createReadStream(staticFile).pipe(res);
            return;
          }
        }
        respond(res, 404, {
          success: false,
          error: { code: 'NOT_FOUND', message: 'Route not found: ' + method + ' ' + pathname },
        });
        return;
      }

      // SSE streaming routes bypass standard request/response cycle
      if (route && route.path === '/api/stream/notifications' && method === 'GET') {
        var sseHandlerInfo = functionRegistry.get(route.handler);
        if (sseHandlerInfo && typeof sseHandlerInfo.implementation === 'function') {
          req.query = query;
          req.params = routeParams;
          log.info('SSE stream request', { method: method, path: pathname });
          sseHandlerInfo.implementation(req, res);
        }
        return;
      }

      if (!authenticationMiddleware(req, res, route)) return;
      if (!authorizationMiddleware(req, res, route)) return;
      if(principalRequest && req.user && !auth.checkPerm(req.user,"admin:*") && !auth.checkPerm(req.user,"app:principaled:use")){respond(res,403,{success:false,error:{code:"APP_FORBIDDEN",message:"Principal’Ed scope required"}});return;}

      if(route.moduleName==='service_host' && ['service_host_uploadBinary','service_host_imageBinary'].includes(route.handler)){
        if(!rateLimitMiddleware(req,res)||!passwordChangeRequired(req,res,pathname,method,respond))return;
        const raw=functionRegistry.get(route.handler);req.params=routeParams;req.query=query;
        await raw.implementation(req,res,contextRegistry[raw.module]);return;
      }
      var body = {};
      if (['POST', 'PUT', 'PATCH', 'DELETE'].indexOf(method) !== -1) {
        body = await readBody(req, pathname === '/nervous-breakdown/import' ? 16 * 1024 * 1024 : pathname.indexOf('/documents/') === 0 ? 14 * 1024 * 1024 : /^\/api\/timsys\/v1\/apps\/(?:tpt|principaled)\/shared\/school-planning\/1\.0\.0\/rpc$/.test(pathname) ? 8 * 1024 * 1024 : 1024 * 1024);
      }

      if (!sanitizationMiddleware(req)) return;
      if (!rateLimitMiddleware(req, res)) return;

      if (!passwordChangeRequired(req, res, pathname, method, respond)) return;

      log.info('Request: ' + method + ' ' + pathname, {
        method: method,
        path: pathname,
        userId: req.user ? req.user.id : 'anonymous',
      });

      var handler = functionRegistry.get(route.handler);
      if (!handler || typeof handler.implementation !== 'function') {
        respond(res, 500, {
          success: false,
          error: { code: 'INTERNAL_ERROR', message: 'Handler not found: ' + route.handler },
        });
        return;
      }

      var handlerReq = {
        method: method,
        query: query,
        body: body,
        params: routeParams,
        user: req.user,
        headers: req.headers,
        cookies: req.cookies,
      };

      var moduleName = handler.module || 'unknown';
      var moduleCtx = contextRegistry[moduleName] || { requestTime: start };

      // Supply cooperative cancellation to hosted services without changing existing handlers.
      const requestController = new AbortController();
      const abortRequest = () => requestController.abort();
      req.once('aborted', abortRequest);
      res.once('close', abortRequest);
      handlerReq.signal = requestController.signal;
      var result;
      try { result = await handler.implementation(handlerReq, moduleCtx); }
      finally { req.removeListener('aborted', abortRequest); res.removeListener('close', abortRequest); }

      var statusCode = result && result.statusCode ? result.statusCode : 200;
      var responseData;
      if (moduleName === 'service_host') {
        // The versioned host owns its envelope, including protocol and contract identity.
        responseData = result;
      } else if (result && Array.isArray(result.data)) {
        responseData = { success: result.success !== undefined ? result.success : true, data: result.data };
      } else if (result && result.data) {
        responseData = { success: result.success !== undefined ? result.success : true, data: result.data };
      } else if (result) {
        responseData = result;
      } else {
        responseData = { success: true };
      }
      respond(res, statusCode, responseData, moduleName === 'service_host');

      metrics.timing('http.request_duration_ms', Date.now() - start, { method: method, path: pathname });
      metrics.timing('platform.module.request_duration_ms', Date.now() - start, { module: moduleName });
      metrics.gauge('platform.module.last_activity', Date.now(), { module: moduleName });
      if (statusCode >= 500) metrics.increment('platform.module.errors_total', { module: moduleName });

    } catch (err) {
      log.error('HTTP request failed', {
        method: method,
        path: pathname,
        error: err.message,
        stack: err.stack,
      });
      metrics.increment('http.errors_total', { method: method, path: pathname });
      metrics.increment('platform.module.errors_total', { module: route && route.moduleName || 'platform' });
      var clientError = err && err.code === 'INVALID_APP_SCOPE';
      respond(res, clientError ? 400 : 500, {
        success: false,
        error: { code: clientError ? err.code : 'INTERNAL_ERROR', message: err.message },
      });
    }
  });
}

function readBody(req, maxBytes) {
  return new Promise(function(resolve, reject) {
    var data = '';
    var limit = maxBytes || 1024 * 1024;
    req.on('data', function(chunk) {
      data += chunk;
      if (data.length > limit) reject(new Error('Request body too large'));
    });
    req.on('end', function() {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

function respond(res, statusCode, data, preserveServiceMeta = false) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(Object.assign({}, data, {
    meta: {
      timestamp: new Date().toISOString(),
      requestId: crypto.randomUUID(),
      ...(preserveServiceMeta ? data.meta : {}),
    },
  })));
}

var currentServer = null;

if (require.main === module) {
  bootPlatform().then(function(server) {
    currentServer = server;
    process.on('SIGTERM', function() {
      log.info('SIGTERM received, shutting down...');
      shutdownPlatform(currentServer).then(function() { process.exit(0); });
    });
    process.on('SIGINT', function() {
      log.info('SIGINT received, shutting down...');
      shutdownPlatform(currentServer).then(function() { process.exit(0); });
    });
  }).catch(function(err) {
    log.error('Platform failed to start', { error: err.message, stack: err.stack });
    process.exit(1);
  });
}

module.exports = { bootPlatform: bootPlatform, createServer: createServer, shutdownPlatform: shutdownPlatform };

