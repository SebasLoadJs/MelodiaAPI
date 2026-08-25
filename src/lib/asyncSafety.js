'use strict'

const installed = Symbol('melodiaAsyncSafetyInstalled')

function wrapHandler(handler) {
  if (Array.isArray(handler)) return handler.map(wrapHandler)
  if (typeof handler !== 'function') return handler
  if (handler.__melodiaAsyncSafe) return handler

  let wrapped
  if (handler.length === 4) {
    wrapped = function asyncErrorHandler(err, req, res, next) {
      try {
        const result = handler.call(this, err, req, res, next)
        if (result && typeof result.then === 'function') result.catch(next)
        return result
      } catch (error) {
        return next(error)
      }
    }
  } else {
    wrapped = function asyncHandler(req, res, next) {
      try {
        const result = handler.call(this, req, res, next)
        if (result && typeof result.then === 'function') result.catch(next)
        return result
      } catch (error) {
        return next(error)
      }
    }
  }

  Object.defineProperty(wrapped, '__melodiaAsyncSafe', { value: true })
  return wrapped
}

function installAsyncSafety(app) {
  if (!app || app[installed]) return app
  Object.defineProperty(app, installed, { value: true })

  const methods = ['use', 'all', 'get', 'post', 'put', 'patch', 'delete', 'options', 'head']
  for (const method of methods) {
    const original = app[method]
    if (typeof original !== 'function') continue

    app[method] = function safeRegistration(...args) {
      // app.get('setting') reads an Express setting and does not register a route.
      if (method === 'get' && args.length === 1) return original.apply(this, args)
      return original.apply(this, args.map(wrapHandler))
    }
  }

  return app
}

module.exports = {
  installAsyncSafety,
  wrapHandler
}
